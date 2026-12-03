import { ErrorCode } from '@/constants/error-code.constant';
import {
  BANKRUPTCY_BOT_LEVEL,
  BANKRUPTCY_COOLDOWN_DAYS,
  BANKRUPTCY_CRITICAL_BALANCE,
  BANKRUPTCY_FLOOR_WEEKS,
  BANKRUPTCY_RESET_ELO,
  BANKRUPTCY_WARNING_BALANCE,
  BankruptcyEventEntity,
  BankruptcyEventKind,
  BankruptcyMailStatus,
  FINANCE_BALANCE_FLOOR,
  FinanceEntity,
  TeamEntity,
  TeamFinancialStatus,
  TransactionEntity,
  UserEntity,
  UserOnboardingStatus,
  Uuid,
  createTeam,
} from '@goalxi/database';
import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { MailSystemService } from '../mail/mail-system.service';
import { BankruptcyAuctionService } from './bankruptcy-auction.service';
import {
  BankruptcyMailContext,
  buildBankruptcyMail,
} from './bankruptcy-mail.templates';

export interface BankruptcyEvaluationInput {
  teamId: number;
  season: number;
  week: number;
  settlement: {
    balance: number;
    sponsorship: number;
    expensesDue: number;
    expensesPaid: number;
    capped: boolean;
    alreadySettled: boolean;
  };
}

@Injectable()
export class BankruptcyService {
  private readonly logger = new Logger(BankruptcyService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly auctionService: BankruptcyAuctionService,
    private readonly mailService: MailSystemService,
  ) {}

  async evaluate(input: BankruptcyEvaluationInput): Promise<void> {
    const { teamId, season, week } = input;
    let eventId: string | null = null;

    await this.dataSource.transaction(async (manager) => {
      const team = await manager
        .getRepository(TeamEntity)
        .createQueryBuilder('team')
        .setLock('pessimistic_write')
        .where('team.id = :teamId', { teamId })
        .getOne();

      if (!team || team.isBot || !team.userId) return;

      const user = await manager
        .getRepository(UserEntity)
        .findOne({ where: { id: team.userId as Uuid } });
      if (!user) return;

      if (
        team.lastEvaluatedSeason === season &&
        team.lastEvaluatedWeek === week
      ) {
        return;
      }

      const balance = input.settlement.alreadySettled
        ? await this.currentBalance(manager, teamId, input.settlement.balance)
        : input.settlement.balance;
      const capped = input.settlement.alreadySettled
        ? await this.wasCapped(manager, teamId, season, week)
        : input.settlement.capped;

      const atFloor = balance <= FINANCE_BALANCE_FLOOR;
      const nextFloorWeeks = atFloor && capped ? team.floorWeeks + 1 : 0;
      const status = this.decideStatus(balance, capped, nextFloorWeeks);

      team.financialStatus = status;
      team.floorWeeks = nextFloorWeeks;
      team.lastEvaluatedSeason = season;
      team.lastEvaluatedWeek = week;

      if (status === TeamFinancialStatus.BANKRUPT) {
        const event = await this.convertToBot(
          manager,
          team,
          user,
          season,
          week,
          balance,
          capped,
          input.settlement,
        );
        eventId = event.id;
        return;
      }

      if (
        status === TeamFinancialStatus.WARNING &&
        team.warningSentSeason !== season
      ) {
        team.warningSentSeason = season;
        const event = await this.createEvent(
          manager,
          team,
          team.userId as Uuid,
          season,
          week,
          BankruptcyEventKind.WARNING,
          balance,
          capped,
          input.settlement,
        );
        eventId = event.id;
      } else if (
        status === TeamFinancialStatus.CRITICAL &&
        team.criticalSentSeason !== season
      ) {
        team.criticalSentSeason = season;
        const event = await this.createEvent(
          manager,
          team,
          team.userId as Uuid,
          season,
          week,
          BankruptcyEventKind.CRITICAL,
          balance,
          capped,
          input.settlement,
        );
        eventId = event.id;
      }

      await manager.save(team);
    });

    if (eventId) {
      await this.sendEventMail(eventId);
    }
  }

  /**
   * Called from onboarding before enqueueing a claim (and again by the
   * assigner as a defence in depth).
   */
  async claimGuard(user: UserEntity): Promise<void> {
    if (user.bankruptcyUntil && user.bankruptcyUntil.getTime() > Date.now()) {
      throw new ForbiddenException({
        message: 'Bankruptcy cooldown is still active',
        code: ErrorCode.E004,
        bankruptcyUntil: user.bankruptcyUntil,
      });
    }
  }

  async resetTeamFinancialState(
    manager: EntityManager,
    teamId: number,
  ): Promise<void> {
    await manager.query(
      `UPDATE "team"
          SET "financial_status" = 'healthy',
              "floor_weeks" = 0,
              "last_evaluated_season" = NULL,
              "last_evaluated_week" = NULL,
              "warning_sent_season" = NULL,
              "critical_sent_season" = NULL
        WHERE "id" = $1`,
      [teamId],
    );
  }

  private decideStatus(
    balance: number,
    capped: boolean,
    floorWeeks: number,
  ): TeamFinancialStatus {
    if (floorWeeks >= BANKRUPTCY_FLOOR_WEEKS) {
      return TeamFinancialStatus.BANKRUPT;
    }
    if (balance <= BANKRUPTCY_CRITICAL_BALANCE || capped) {
      return TeamFinancialStatus.CRITICAL;
    }
    if (balance < BANKRUPTCY_WARNING_BALANCE) {
      return TeamFinancialStatus.WARNING;
    }
    return TeamFinancialStatus.HEALTHY;
  }

  private async currentBalance(
    manager: EntityManager,
    teamId: number,
    fallback: number,
  ): Promise<number> {
    const finance = await manager
      .getRepository(FinanceEntity)
      .findOne({ where: { teamId } });
    return finance?.balance ?? fallback;
  }

  private async wasCapped(
    manager: EntityManager,
    teamId: number,
    season: number,
    week: number,
  ): Promise<boolean> {
    const count = await manager
      .getRepository(TransactionEntity)
      .createQueryBuilder('t')
      .where('t.teamId = :teamId', { teamId })
      .andWhere('t.season = :season', { season })
      .andWhere('t.week = :week', { week })
      .andWhere(`t.description LIKE '%(capped at debt floor)%'`)
      .getCount();
    return count > 0;
  }

  private async convertToBot(
    manager: EntityManager,
    team: TeamEntity,
    user: UserEntity,
    season: number,
    week: number,
    balance: number,
    capped: boolean,
    settlement: BankruptcyEvaluationInput['settlement'],
  ): Promise<BankruptcyEventEntity> {
    await this.auctionService.cancelForTeam(manager, team.id);

    const userId = user.id;
    const teamName = team.name;

    await createTeam(manager, {
      existingTeamId: team.id,
      leagueId: team.leagueId as number,
      name: teamName,
      nationality: team.nationality ?? 'CN',
      isBot: true,
      userId: null,
      botLevel: BANKRUPTCY_BOT_LEVEL,
      season,
    });

    await manager.query(
      `UPDATE "team"
          SET "financial_status" = 'bankrupt',
              "floor_weeks" = 0,
              "last_evaluated_season" = $2,
              "last_evaluated_week" = $3,
              "warning_sent_season" = NULL,
              "critical_sent_season" = NULL,
              "bench_config" = NULL,
              "locked_cash" = 0,
              "scout_draws_this_week" = 0,
              "scout_week_index" = NULL,
              "training_intensity_last_changed_at" = NULL,
              "stamina_training_intensity" = 0.1,
              "elo_rating" = $4
        WHERE "id" = $1`,
      [team.id, season, week, BANKRUPTCY_RESET_ELO],
    );

    const bankruptcyUntil = new Date(
      Date.now() + BANKRUPTCY_COOLDOWN_DAYS * 24 * 60 * 60 * 1000,
    );
    await manager.update(UserEntity, userId, {
      onboardingStatus: UserOnboardingStatus.BANKRUPT,
      bankruptcyUntil,
    });

    return this.createEvent(
      manager,
      team,
      userId,
      season,
      week,
      BankruptcyEventKind.BANKRUPTCY,
      balance,
      capped,
      settlement,
    );
  }

  private async createEvent(
    manager: EntityManager,
    team: TeamEntity,
    userId: Uuid,
    season: number,
    week: number,
    kind: BankruptcyEventKind,
    balance: number,
    capped: boolean,
    settlement: BankruptcyEvaluationInput['settlement'],
  ): Promise<BankruptcyEventEntity> {
    const event = manager.create(BankruptcyEventEntity, {
      teamId: team.id,
      userId,
      season,
      week,
      kind,
      balance,
      debt: Math.max(0, -balance),
      expensesDue: settlement.expensesDue,
      expensesPaid: settlement.expensesPaid,
      capped,
      mailStatus: BankruptcyMailStatus.PENDING,
      mailThreadId: null,
      mailError: null,
      mailAttempts: 0,
    });
    return manager.save(event);
  }

  private async sendEventMail(eventId: string): Promise<void> {
    const repository = this.dataSource.getRepository(BankruptcyEventEntity);
    const event = await repository.findOne({
      where: { id: eventId },
      relations: ['team', 'user'],
    });
    if (!event || event.mailStatus === BankruptcyMailStatus.SENT) return;

    if (!event.user || !event.team) {
      await repository.update(event.id, {
        mailStatus: BankruptcyMailStatus.SKIPPED,
        mailError: 'user_or_team_missing',
        mailAttempts: event.mailAttempts + 1,
      });
      return;
    }

    const kind = event.kind;
    const dedupeKey =
      kind === BankruptcyEventKind.BANKRUPTCY
        ? `bankruptcy:${event.teamId}:${event.userId}:${event.season}:${event.week}`
        : `finance-${kind}:${event.teamId}:${event.userId}:${event.season}`;

    const context: BankruptcyMailContext = {
      teamName: event.team.name,
      season: event.season,
      week: event.week,
      balance: event.balance,
      debt: event.debt,
      expensesDue: event.expensesDue,
      expensesPaid: event.expensesPaid,
      cooldownUntil: event.user.bankruptcyUntil,
    };
    const mail = buildBankruptcyMail(
      kind,
      context,
      event.user.preferredLanguage ?? 'en',
    );

    try {
      const result = await this.mailService.sendAutomated({
        userIds: [event.userId as Uuid],
        subject: mail.subject,
        body: mail.body,
        dedupeKey,
        severity: kind === BankruptcyEventKind.WARNING ? 'warning' : 'critical',
      });

      let mailStatus = BankruptcyMailStatus.FAILED;
      let mailError: string | null = 'send_failed';
      if (result.sent > 0) {
        mailStatus = BankruptcyMailStatus.SENT;
        mailError = null;
      } else if (result.skipped > 0) {
        mailStatus = BankruptcyMailStatus.SKIPPED;
        mailError = 'skipped';
      }

      await repository.update(event.id, {
        mailStatus,
        mailError,
        mailThreadId: result.sent > 0 ? (result.threadIds[0] ?? null) : null,
        mailAttempts: event.mailAttempts + 1,
      });
    } catch (error) {
      this.logger.error(
        `Bankruptcy mail failed for event ${event.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
      await repository.update(event.id, {
        mailStatus: BankruptcyMailStatus.FAILED,
        mailError: error instanceof Error ? error.message : String(error),
        mailAttempts: event.mailAttempts + 1,
      });
    }
  }

  async retryPendingMails(limit = 100): Promise<number> {
    const rows = await this.dataSource
      .getRepository(BankruptcyEventEntity)
      .createQueryBuilder('e')
      .where('e.mailStatus IN (:...statuses)', {
        statuses: [BankruptcyMailStatus.PENDING, BankruptcyMailStatus.FAILED],
      })
      .andWhere('e.mailAttempts < 5')
      .andWhere("e.createdAt > NOW() - INTERVAL '7 days'")
      .orderBy('e.createdAt', 'ASC')
      .limit(limit)
      .getMany();

    for (const row of rows) {
      await this.sendEventMail(row.id);
    }
    return rows.length;
  }
}

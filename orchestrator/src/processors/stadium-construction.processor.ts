import { Processor, WorkerHost, OnWorkerEvent } from '@nestjs/bullmq';
import { Injectable, Logger, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, MoreThan, Repository } from 'typeorm';
import { Job } from 'bullmq';
import {
  FinanceEntity,
  MatchEntity,
  SEAT_DEMOLISH_REFUND_RATE,
  STADIUM_COST_PER_SEAT,
  STADIUM_MIN_CAPACITY,
  StadiumConstructionEntity,
  StadiumConstructionKind,
  StadiumConstructionStatus,
  StadiumEntity,
  TeamEntity,
  TransactionEntity,
  TransactionType,
  scheduleSeasonWeek,
  stadiumCapacityCap,
} from '@goalxi/database';
import { NotificationService } from '../notification/notification.service';
import { NotificationType } from '../notification/notification.service';

/**
 * §5 Stadium �?Weekly tick for queued construction / demolition projects.
 *
 * Triggered by `WeeklySettlementService` every Thursday at 00:00 alongside
 * training / condition settlement. Decrements `remaining_weeks` on every
 * in-flight row, and on the tick where it hits 0:
 *   - updates `StadiumEntity.capacity`
 *   - records a refund transaction for DEMOLISH (paid from finance ledger)
 *   - emits a `STADIUM_CONSTRUCTION_COMPLETED` notification to the team
 *     manager (skipped for bot teams with no userId)
 *
 * Race-free against user input because the api service refuses new projects
 * while one is IN_PROGRESS for the team.
 */
@Injectable()
@Processor('construction-settlement')
export class StadiumConstructionProcessor extends WorkerHost {
  /** One game week in real time — the unit `totalWeeks` is expressed in. */
  private static readonly WEEK_MS = 7 * 24 * 60 * 60 * 1000;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(StadiumConstructionEntity)
    private readonly constructionRepo: Repository<StadiumConstructionEntity>,
    @InjectRepository(StadiumEntity)
    private readonly stadiumRepo: Repository<StadiumEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(MatchEntity)
    private readonly matchRepo: Repository<MatchEntity>,
    private readonly notificationService: NotificationService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    this.logger.info(
      `[StadiumConstructionProcessor] Starting tick (job ${job.id})`,
    );

    const start = Date.now();
    const inFlight = await this.constructionRepo.find({
      where: {
        status: StadiumConstructionStatus.IN_PROGRESS,
        remainingWeeks: MoreThan(0),
      },
    });

    let completed = 0;
    let ticked = 0;
    const { season, week } = await this.getCurrentSeasonAndWeek();
    const now = Date.now();

    for (const row of inFlight) {
      // Progress is derived from wall-clock time, not from "how many ticks we
      // happened to receive". A weekly cron can be missed outright — the
      // process is restarted between Thursdays, the machine sleeps, a deploy
      // lands at 00:00 — and a tick counter then freezes the project forever.
      // That is exactly how a 1-week expansion sat at 0% for 11 days.
      // Anchoring on `createdAt` means a single run, whenever it happens,
      // catches every project up to the week it should be in.
      const elapsedWeeks = Math.floor(
        (now - new Date(row.createdAt).getTime()) /
          StadiumConstructionProcessor.WEEK_MS,
      );
      const remaining = Math.max(0, row.totalWeeks - elapsedWeeks);

      if (remaining > 0) {
        row.remainingWeeks = remaining;
        await this.constructionRepo.save(row);
        ticked++;
        continue;
      }

      await this.finalise(row, { season, week });
      completed++;
    }

    const duration = Date.now() - start;
    this.logger.info(
      `[StadiumConstructionProcessor] Done: ${completed} completed, ${ticked} ticked in ${duration}ms`,
    );

    return { ticked, completed, durationMs: duration };
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job) {
    this.logger.debug(`Job ${job.id} completed`);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, err: Error) {
    this.logger.error(`Job ${job.id} failed: ${err.message}`, err.stack);
  }

  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Apply the capacity change, refund (DEMOLISH), and notify the manager.
   * All three commit atomically inside a single DB transaction.
   */
  private async finalise(
    row: StadiumConstructionEntity,
    processingWeek: { season: number; week: number },
  ): Promise<void> {
    const refundAmount =
      row.kind === StadiumConstructionKind.DEMOLISH
        ? Math.floor(
            row.deltaSeats * STADIUM_COST_PER_SEAT * SEAT_DEMOLISH_REFUND_RATE,
          )
        : 0;

    await this.dataSource.transaction(async (manager) => {
      const stadiumRepo = manager.getRepository(StadiumEntity);
      const financeRepo = manager.getRepository(FinanceEntity);
      const transactionRepo = manager.getRepository(TransactionEntity);
      const constructionRepo = manager.getRepository(StadiumConstructionEntity);

      const stadium = await stadiumRepo.findOne({
        where: { teamId: row.teamId },
      });
      if (!stadium) {
        this.logger.error(
          `Stadium vanished mid-construction for team ${row.teamId} �?skipping`,
        );
        return;
      }

      if (row.kind === StadiumConstructionKind.UPGRADE) {
        // An upgrade moves the ceiling, never a seat. `deltaSeats` is 0 on
        // these rows so the capacity branch would be a no-op, but branching
        // explicitly keeps a future change to the EXPAND maths from silently
        // applying a seat delta to an upgrade.
        stadium.level = row.targetLevel ?? (stadium.level ?? 1) + 1;
      } else {
        const proposed =
          row.kind === StadiumConstructionKind.EXPAND
            ? stadium.capacity + row.deltaSeats
            : stadium.capacity - row.deltaSeats;
        stadium.capacity = Math.max(STADIUM_MIN_CAPACITY, proposed);
      }
      await stadiumRepo.save(stadium);

      if (refundAmount > 0) {
        const finance = await financeRepo.findOne({
          where: { teamId: row.teamId },
          lock: { mode: 'pessimistic_write' },
        });
        if (finance) {
          finance.balance += refundAmount;
          await financeRepo.save(finance);
          await transactionRepo.save(
            transactionRepo.create({
              teamId: row.teamId,
              amount: refundAmount,
              type: TransactionType.OTHER_INCOME,
              season: processingWeek.season,
              week: processingWeek.week,
              description: `Stadium demolition completed (-${row.deltaSeats.toLocaleString()} �?${stadium.capacity.toLocaleString()})`,
              relatedId: String(row.id),
            }),
          );
        } else {
          this.logger.error(
            `Finance record missing for team ${row.teamId} �?refund of ${refundAmount} skipped`,
          );
        }
      }

      row.status = StadiumConstructionStatus.COMPLETED;
      row.remainingWeeks = 0;
      row.refund = refundAmount;
      row.seasonCompleted = processingWeek.season;
      row.weekCompleted = processingWeek.week;
      row.completedAt = new Date();
      await constructionRepo.save(row);
    });

    const team = await this.teamRepo.findOne({ where: { id: row.teamId } });
    const isUpgrade = row.kind === StadiumConstructionKind.UPGRADE;
    // The inbox row opens the stadium page, so carry its id — the manager has
    // no other route from the notification to the ground.
    const stadium = team?.userId
      ? await this.stadiumRepo.findOne({ where: { teamId: row.teamId } })
      : null;
    const stadiumId = stadium?.id ?? null;
    if (team?.userId) {
      await this.notificationService.create(
        team.userId,
        NotificationType.STADIUM_CONSTRUCTION_COMPLETED,
        isUpgrade
          ? 'notification.stadiumUpgradeCompleted'
          : 'notification.stadiumConstructionCompleted',
        isUpgrade
          ? {
              teamId: row.teamId,
              stadiumId,
              kind: row.kind,
              level: row.targetLevel,
              capacityCap: stadiumCapacityCap(row.targetLevel ?? 1),
              weeks: row.totalWeeks,
            }
          : {
              teamId: row.teamId,
              stadiumId,
              kind: row.kind,
              delta: row.deltaSeats,
              newCapacity: row.endingCapacity,
              weeks: row.totalWeeks,
            },
      );
    } else if (team?.isBot) {
      this.logger.debug(
        `Skipping notification for bot team ${row.teamId} (construction completed)`,
      );
    } else {
      this.logger.warn(
        `Team ${row.teamId} has no userId �?cannot notify of completed construction`,
      );
    }

    this.logger.info(
      isUpgrade
        ? `Stadium upgrade completed for team ${row.teamId}: now level ${row.targetLevel}`
        : `Stadium ${row.kind.toLowerCase()} completed for team ${row.teamId}: ${row.deltaSeats} seats �?${row.endingCapacity}`,
    );
  }

  /**
   * Season/week the fixture list has reached — the week the completion
   * belongs to. `MAX(match.week)` would be the last scheduled week of a
   * pre-generated season, not today's.
   */
  private async getCurrentSeasonAndWeek(): Promise<{
    season: number;
    week: number;
  }> {
    return scheduleSeasonWeek(this.matchRepo);
  }
}

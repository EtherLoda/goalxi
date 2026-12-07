import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Inject, Optional } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Job } from 'bullmq';
import {
  FanEntity,
  LeagueStandingEntity,
  StaffEntity,
  StaffRole,
  TeamEntity,
  getFanCap,
  FAN_SETTLEMENT_TICKS_PER_WEEK,
  calculateFanSettlementChange as computeFanSettlementChange,
  calculateFanEmotionReversion,
} from '@goalxi/database';
import {
  NotificationService,
  NotificationType,
} from '../notification/notification.service';

@Injectable()
@Processor('fan-settlement')
export class FanProcessor extends WorkerHost {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(FanEntity)
    private fanRepo: Repository<FanEntity>,
    @InjectRepository(TeamEntity)
    private teamRepo: Repository<TeamEntity>,
    @Optional()
    private readonly notificationService?: NotificationService,
    @Optional()
    @InjectRepository(LeagueStandingEntity)
    private readonly standingRepo?: Repository<LeagueStandingEntity>,
    @Optional()
    @InjectRepository(StaffEntity)
    private readonly staffRepo?: Repository<StaffEntity>,
  ) {
    super();
  }

  /**
   * Pure helper delegating to `@goalxi/database`'s 7-tier season-expectation
   * semi-weekly fan growth calculator (2 ticks/week). Exported as a static so
   * unit specs can test it directly without spinning up a Nest container.
   */
  static calculateFanSettlementChange(
    currentFans: number,
    cap: number,
    fanEmotion: number,
    seasonExpectation: number = 4,
    leaguePosition: number | null = null,
    matchesPlayed: number | null = null,
    marketingDirectorLevel: number = 0,
  ): number {
    return computeFanSettlementChange({
      currentFans,
      cap,
      fanEmotion,
      seasonExpectation,
      leaguePosition,
      matchesPlayed,
      marketingDirectorLevel,
      ticksPerWeek: FAN_SETTLEMENT_TICKS_PER_WEEK,
    });
  }

  /**
   * Backward-compatible static helper for full-week equivalent fan change.
   */
  static calculateWeeklyFanChange(
    currentFans: number,
    cap: number,
    fanEmotion: number,
    seasonExpectation: number = 4,
    leaguePosition: number | null = null,
    matchesPlayed: number | null = null,
  ): number {
    return computeFanSettlementChange({
      currentFans,
      cap,
      fanEmotion,
      seasonExpectation,
      leaguePosition,
      matchesPlayed,
      ticksPerWeek: 1,
    });
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const slotLabel = job.data?.slot ? ` (${job.data.slot})` : '';
    this.logger.info(
      `[FanProcessor] Starting semi-weekly fan settlement${slotLabel}...`,
    );

    const startTime = Date.now();

    try {
      // Get all teams with league info
      const teams = await this.teamRepo.find({
        relations: ['league'],
      });

      // Batch-load current-season standings (played > 0) so we can evaluate
      // league position and early-season sample reliability in O(1).
      const standingByTeamId = new Map<
        number,
        { position: number; played: number }
      >();
      const season = job.data?.season;
      if (this.standingRepo && typeof season === 'number' && season >= 1) {
        const standings = await this.standingRepo.find({
          where: { season },
          select: ['teamId', 'position', 'played'],
        });
        for (const s of standings) {
          if (s.played > 0 && s.position >= 1) {
            standingByTeamId.set(s.teamId, {
              position: s.position,
              played: s.played,
            });
          }
        }
      }

      // Batch-load active Marketing Directors (`StaffRole.FINANCE_DIRECTOR`) in O(1)
      const marketingLevelByTeamId = new Map<number, number>();
      if (this.staffRepo) {
        const directors = await this.staffRepo.find({
          where: { role: StaffRole.FINANCE_DIRECTOR, isActive: true },
          select: ['teamId', 'level'],
        });
        for (const d of directors) {
          const prev = marketingLevelByTeamId.get(d.teamId) ?? 0;
          if (d.level > prev) {
            marketingLevelByTeamId.set(d.teamId, d.level);
          }
        }
      }

      let totalFansUpdated = 0;

      for (const team of teams) {
        const fan = await this.fanRepo.findOne({ where: { teamId: team.id } });
        if (!fan) continue;

        const tier = team.league?.tier || 4;
        const cap = getFanCap(tier);
        const standing = standingByTeamId.get(team.id);
        const leaguePosition = standing?.position ?? null;
        const matchesPlayed = standing?.played ?? null;
        const marketingDirectorLevel = marketingLevelByTeamId.get(team.id) ?? 0;

        const change = FanProcessor.calculateFanSettlementChange(
          fan.totalFans,
          cap,
          fan.fanEmotion,
          fan.seasonExpectation ?? 1,
          leaguePosition,
          matchesPlayed,
          marketingDirectorLevel,
        );
        const prevTotal = fan.totalFans;
        const nextTotal = Math.max(1000, prevTotal + Math.round(change));
        const actualDelta = nextTotal - prevTotal;

        fan.totalFans = nextTotal;
        fan.lastWeeklyChange = actualDelta;
        // Gentle semi-weekly reversion (~5.1%/tick ≈ 10%/week toward 50) so
        // emotion doesn't stick at 0 or 100 while preserving weekly decay pace.
        fan.fanEmotion = calculateFanEmotionReversion(
          fan.fanEmotion,
          FAN_SETTLEMENT_TICKS_PER_WEEK,
        );

        await this.fanRepo.save(fan);
        totalFansUpdated++;

        if (
          this.notificationService &&
          !team.isBot &&
          team.userId &&
          actualDelta !== 0
        ) {
          try {
            const isGain = actualDelta > 0;
            await this.notificationService.create(
              team.userId,
              NotificationType.FAN_COUNT_CHANGED,
              isGain
                ? 'notification.fanCountIncreased'
                : 'notification.fanCountDecreased',
              {
                delta: Math.abs(actualDelta),
                signedDelta: actualDelta,
                totalFans: nextTotal,
                season: job.data?.season,
                week: job.data?.week,
              },
            );
          } catch (notifyErr) {
            this.logger.warn(
              `[FanProcessor] Failed to notify user ${team.userId} for team ${team.id}: ${
                notifyErr instanceof Error ? notifyErr.message : String(notifyErr)
              }`,
            );
          }
        }
      }

      const duration = Date.now() - startTime;
      this.logger.info(
        `[FanProcessor] Fan settlement completed! ` +
          `${totalFansUpdated} teams updated ` +
          `in ${duration}ms`,
      );

      return {
        teamsProcessed: teams.length,
        fansUpdated: totalFansUpdated,
        duration,
      };
    } catch (error) {
      this.logger.error(
        '[FanProcessor] Error processing fan settlement',
        error,
      );
      throw error;
    }
  }
}

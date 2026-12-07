import { InjectQueue } from '@nestjs/bullmq';
import {
  Injectable,
  Inject,
  OnApplicationBootstrap,
  OnModuleInit,
} from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { Queue } from 'bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  MatchEntity,
  TeamEntity,
  currentSeasonWeek,
  resolveGameStart,
  resolveInitDate,
  GAME_SETTINGS,
  isBeforeGameStart,
} from '@goalxi/database';

import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';
import { FinanceSeasonSummaryService } from '../services/finance-season-summary.service';

@Injectable()
export class FinanceSchedulerService
  implements OnModuleInit, OnApplicationBootstrap
{
  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  // Resolved from `system_config.init_date` in `onModuleInit` (with
  // `resolveGameStart(GAME_START_DATE)` as constructor fallback for tests).
  private gameStart: Date;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectQueue('finance-settlement')
    private readonly financeQueue: Queue,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(MatchEntity)
    private readonly matchRepo: Repository<MatchEntity>,
    @Inject(FinanceSeasonSummaryService)
    private readonly financeSeasonSummaryService: FinanceSeasonSummaryService,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  async onModuleInit(): Promise<void> {
    if (this.matchRepo?.manager) {
      this.gameStart = await resolveInitDate(
        this.matchRepo.manager,
        process.env.GAME_START_DATE,
      );
    }
  }

  /**
   * Get current season and week. Delegates to the shared pure
   * function in @goalxi/database so the value matches what
   * `api/src/api/staffs/staffs.service.ts` and the training tick
   * see — three cron handlers that previously each hard-coded
   * `'2026-04-06'` and could disagree if anyone edited one copy
   * but not the others.
   */
  private getCurrentSeasonWeek(): { season: number; week: number } {
    return currentSeasonWeek(new Date(), this.gameStart);
  }

  /**
   * Backfill on boot as well: a deploy can land mid-season, where waiting
   * for the next Monday cron would leave history empty for up to a week.
   * The empty-table guard makes this a no-op after the first run, and the
   * cron lock keeps replicas from aggregating concurrently.
   */
  async onApplicationBootstrap(): Promise<void> {
    const { season } = this.getCurrentSeasonWeek();
    if (season <= 1) {
      return;
    }

    const name = 'settlement.finance.summary.bootstrap';
    const lock = await this.cronLock.acquire(name, 10 * 60_000);
    if (lock.status === 'held') {
      return;
    }

    try {
      await this.bootstrapSeasonSummaries(season - 1);
    } finally {
      if (lock.status === 'acquired') {
        await this.cronLock.release(name, lock.token);
      }
    }
  }

  /**
   * One-shot bootstrap for worlds that were already mid-season when the
   * finance summary feature shipped. The season-start transition is the
   * authoritative generator (it runs when a season actually completes);
   * this only fills seasons that finished before the table existed.
   * Guarded by an empty-table check + try/catch: the weekly settlement
   * must never be blocked by derived (recomputable) data.
   */
  private async bootstrapSeasonSummaries(
    lastCompletedSeason: number,
  ): Promise<void> {
    try {
      const existing = await this.financeSeasonSummaryService.countSummaries();
      if (existing > 0) {
        return;
      }

      const created =
        await this.financeSeasonSummaryService.generateForCompletedSeasons(
          lastCompletedSeason,
        );
      if (created > 0) {
        this.logger.info(
          `[FinanceScheduler] Bootstrapped ${created} finance season summaries for seasons <= ${lastCompletedSeason}`,
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const stack = error instanceof Error ? error.stack : undefined;
      this.logger.error(
        `[FinanceScheduler] Finance season summary bootstrap failed: ${message}`,
        stack,
      );
    }
  }

  /**
   * Weekly finance settlement - scheduled via BullMQ ('finance.weekly', Monday 00:00 UTC)
   * Generates financial data (sponsorship, wages, staff, youth) for the NEW week
   */
  @CronLocked('settlement.finance.weekly', { ttlMs: 15 * 60_000 })
  async processWeeklyFinanceSettlement() {
    // Pre-open (2026-11-23): no weekly settlement before the opening Monday.
    if (isBeforeGameStart(new Date(), this.gameStart)) return;

    this.logger.info(
      '[FinanceScheduler] Starting weekly finance settlement...',
    );

    // Get current season and week from game state
    const { season, week } = this.getCurrentSeasonWeek();

    this.logger.info(
      `[FinanceScheduler] Current game state: Season ${season}, Week ${week}`,
    );

    // Fill seasons that finished before the summary table existed. Once the
    // table has rows the season-start cron owns generation, so this is a
    // single-shot backfill (cheap: one COUNT, no aggregation afterwards).
    if (season > 1) {
      await this.bootstrapSeasonSummaries(season - 1);
    }

    // Get all non-bot teams. BOT teams (isBot=true) are skipped:
    //   - they have no owner, no economic decisions, and their
    //     players' wages are already skipped in player-wage.processor
    //     so any finance settlement writes zero-output rows into
    //     FinanceEntity / TransactionEntity;
    //   - the row count grows unboundedly without this filter
    //     (≈70% of teams in the pyramid are BOT, ~1000+ jobs/week);
    //   - on onboarding claim, a freshly-claimed BOT inherits
    //     ghost sponsorship income in FinanceEntity.balance.
    // Filtering here (not in the processor) also means a future
    // change cannot quietly start emitting finance activity for
    // BOT teams — they would need to be added back to the queue
    // explicitly.
    const teams = await this.teamRepo.find({ where: { isBot: false } });

    // Fan out in parallel. The previous `for` loop awaited each
    // `queue.add` serially — ~1,000 sequential Redis round trips every
    // Monday. `WeeklySettlementService` already uses `Promise.allSettled`
    // for the same reason.
    const results = await Promise.allSettled(
      teams.map((team) =>
        this.financeQueue.add(
          'weekly-settlement',
          {
            teamId: team.id,
            season,
            week,
            type: 'weekly',
          },
          {
            // Business key, NOT `Date.now()`.
            //
            // The old id embedded `Date.now()`, which defeated BullMQ's
            // duplicate-jobId rejection entirely: every fire (restart,
            // deploy, manual re-trigger) minted a fresh key. Since
            // `FinanceService.processWeeklySettlementAtomic` has no
            // `(teamId, season, week)` guard — it unconditionally writes a
            // SPONSORSHIP transaction and adds to `finance.balance`, plus
            // staff / youth / stadium / player-wage lines — a double fire
            // means sponsorship and wages paid twice, from nothing.
            //
            // Same contract as `WeeklySettlementService`
            // (`weekly-${kind}-${season}-week${week}`).
            jobId: `finance-weekly-${team.id}-${season}-week${week}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 60_000 },
            removeOnComplete: { age: 7 * 24 * 3600, count: 500 },
            removeOnFail: { age: 30 * 24 * 3600 },
          },
        ),
      ),
    );

    const failCount = results.filter((r) => r.status === 'rejected').length;
    const successCount = teams.length - failCount;

    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        this.logger.error(
          `[FinanceScheduler] Failed to queue finance settlement for team ${teams[i].id}: ${r.reason?.message ?? r.reason}`,
        );
      }
    });

    this.logger.info(
      `[FinanceScheduler] Finance settlement queued: ${successCount} teams succeeded, ${failCount} failed (Season ${season}, Week ${week})`,
    );
  }
}

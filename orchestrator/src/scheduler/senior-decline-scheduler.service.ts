import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Inject, OnModuleInit, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';
import { Queue } from 'bullmq';
import {
  GAME_SETTINGS,
  currentSeasonWeek,
  resolveGameStart,
  resolveInitDate,
  isBeforeGameStart,
} from '@goalxi/database';

/**
 * Weekly senior-decline scheduler.
 *
 * Fires **Monday 00:00 UTC** and enqueues a single
 * `senior-decline-settlement` job. The corresponding
 * `PlayerDeclineProcessor` then scans every senior player on a
 * non-BOT team and applies one week of age-driven skill decay
 * (see `libs/database/src/services/player-decline.ts`).
 *
 * ## Why Monday, four days before training
 * The regular `WeeklySettlementService` runs Thursday 00:00 UTC and
 * the training worker diffs the snapshot against the post-decline
 * skills, recording the decline in `TrainingUpdateEntity`. By
 * running decline on Monday we get a four-day buffer: if the
 * Monday tick fails or stalls, the Thursday training tick still
 * runs (they share no queue or transaction), and the decline
 * catches up on the next Monday. The training diff for the
 * current week simply won't show the missed decline — a soft
 * failure mode the user can recover from by waiting a week.
 *
 * ## Why one job, not per-team
 * Decline is a global read of every senior player. The work does
 * not split cleanly by team (a player's `team` is only the filter
 * that excludes BOTs; the processor still scans every player).
 * One job keeps the cron simple and matches the pattern used by
 * `YouthProgressionProcessor`.
 *
 * ## Idempotency
 * `jobId = decline-weekly-${season}-week${week}` — the same
 * business key for the same (season, week) is rejected by BullMQ
 * at enqueue time, so a double-trigger (manual replay, deploy
 * restart) queues exactly one job. The processor does not need
 * to be idempotent on its own; it gets to see the job exactly
 * once.
 */
@Injectable()
export class SeniorDeclineSchedulerService implements OnModuleInit {
  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  // Resolved from `system_config.init_date` in `onModuleInit` (with
  // `resolveGameStart(GAME_START_DATE)` as constructor fallback for tests).
  private gameStart: Date;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectQueue('senior-decline-settlement')
    private readonly declineQueue: Queue,
    @Optional()
    @InjectDataSource()
    private readonly dataSource?: DataSource,
  ) {
    this.gameStart = resolveGameStart(process.env.GAME_START_DATE);
  }

  async onModuleInit(): Promise<void> {
    if (this.dataSource?.manager) {
      this.gameStart = await resolveInitDate(
        this.dataSource.manager,
        process.env.GAME_START_DATE,
      );
    }
  }

  private getCurrentSeasonWeek(): { season: number; week: number } {
    return currentSeasonWeek(new Date(), this.gameStart);
  }

  // Fires at the same instant as `finance-scheduler` and two
  // `settlement.season.*` crons (all Monday 00:00 UTC; the third season
  // cron is on Tuesday). They are logically independent, so each needs
  // its OWN lock name — sharing one would not serialise them, it would
  // make one of them SKIP its tick, silently. See the "One lock per
  // handler" note in `CronLockService`.
  @CronLocked('settlement.senior-decline.weekly', { ttlMs: 15 * 60_000 })
  async triggerWeeklyDecline() {
    // Pre-open (2026-11-23): no weekly settlement before the opening Monday.
    if (isBeforeGameStart(new Date(), this.gameStart)) return;

    const { season, week } = this.getCurrentSeasonWeek();

    this.logger.info(
      `[SeniorDeclineScheduler] Triggering weekly decline for Season ${season}, Week ${week}`,
    );

    const jobId = `decline-weekly-${season}-week${week}`;
    const job = await this.declineQueue.add(
      'process-all-decline',
      { season, week },
      {
        jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: { age: 7 * 24 * 3600, count: 50 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    );

    this.logger.info(
      `[SeniorDeclineScheduler] Queued senior-decline job ${job.id} for S${season}W${week}`,
    );
  }
}

import {
  Injectable,
  Inject,
  OnApplicationBootstrap,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { Cron } from '@nestjs/schedule';
import { InjectQueue } from '@nestjs/bullmq';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Queue } from 'bullmq';
import {
  GAME_SETTINGS,
  currentSeasonWeek,
  resolveGameStart,
  resolveInitDate,
  isBeforeGameStart,
} from '@goalxi/database';

type SettlementKind = 'training' | 'condition' | 'construction' | 'youth';

export type FanSettlementSlot = 'mid' | 'end';

/**
 * Weekly training, condition, stadium construction and youth
 * orchestrator tick (Friday 12:00 UTC), plus the semi-weekly
 * fan settlement tick (Wednesday & Saturday 12:00 UTC) via BullMQ.
 *
 * Each settlement is a single "all teams" BullMQ job that the
 * respective processor drains. The four Friday jobs are enqueued in
 * parallel — a Redis blip on one queue should not block the
 * other three from landing.
 *
 * Every queue this service injects must also be registered in
 * `SchedulerModule` (the producer side), even when the consumer
 * processor lives in its own module (e.g. `YouthModule`).
 *
 * Idempotency contract: every jobId is a business key
 * (`weekly-${kind}-${season}-week${week}` or
 * `fan-semiweekly-${season}-week${week}-${slot}`), NOT `Date.now()`.
 * BullMQ rejects duplicate jobIds at enqueue time, so a tick that
 * runs twice (manual retry, deploy restart, clock skew) queues
 * exactly one job per kind/slot.
 *
 * Retry: 3 attempts with exponential backoff. A full-team
 * training tick that fails halfway (e.g. Postgres restart)
 * retries up to 2 more times before landing in the failed
 * list. Previously the queue had `attempts: 0` (BullMQ default)
 * and any error went straight to dead-letter.
 */
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

@Injectable()
export class WeeklySettlementService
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
    @InjectQueue('training-settlement')
    private trainingQueue: Queue,
    @InjectQueue('condition-settlement')
    private conditionQueue: Queue,
    @InjectQueue('construction-settlement')
    private constructionQueue: Queue,
    @InjectQueue('fan-settlement')
    private fanQueue: Queue,
    @InjectQueue('youth-settlement')
    private youthQueue: Queue,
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

  // Scheduled via BullMQ ('weekly.settlement', Friday 12:00 UTC).
  // Only enqueues; the 4 consumers do the heavy work. The
  // BullMQ business-key jobIds (`weekly-{kind}-{season}-week{n}`)
  // already dedupe the enqueue, so this lock mainly stops two
  // replicas racing the same Friday tick.
  @CronLocked('settlement.weekly.enqueue', { ttlMs: 15 * 60_000 })
  async processWeeklySettlement() {
    // Pre-open (2026-11-23): no weekly settlement before the opening Monday.
    if (isBeforeGameStart(new Date(), this.gameStart)) return;

    const { season, week } = currentSeasonWeek(new Date(), this.gameStart);

    this.logger.info(
      `[WeeklySettlement] Starting tick for Season ${season}, Week ${week}`,
    );

    const queues: Array<{ kind: SettlementKind; queue: Queue }> = [
      { kind: 'training', queue: this.trainingQueue },
      { kind: 'condition', queue: this.conditionQueue },
      { kind: 'construction', queue: this.constructionQueue },
      { kind: 'youth', queue: this.youthQueue },
    ];

    // Enqueue all four in parallel. Each jobId is the same business
    // key for the same (season, week) so a double-trigger (manual
    // replay, restart) dedupes automatically. Each .add returns the
    // existing-job indicator if the jobId was already taken.
    const enqueueResults = await Promise.allSettled(
      queues.map(async ({ kind, queue }) => {
        const jobId = `weekly-${kind}-${season}-week${week}`;
        const job = await queue.add(
          `process-all-${kind}`,
          { season, week },
          {
            jobId,
            attempts: 3,
            backoff: { type: 'exponential', delay: 60_000 },
            removeOnComplete: { age: 7 * 24 * 3600, count: 50 },
            removeOnFail: { age: 30 * 24 * 3600 },
          },
        );
        return { kind, jobId, jobIdFromQueue: job.id };
      }),
    );

    const succeeded: string[] = [];
    const failed: { kind: SettlementKind; reason: string }[] = [];

    for (let i = 0; i < enqueueResults.length; i++) {
      const r = enqueueResults[i];
      const { kind } = queues[i];
      if (r.status === 'fulfilled') {
        succeeded.push(kind);
      } else {
        const reason =
          r.reason instanceof Error ? r.reason.message : String(r.reason);
        failed.push({ kind, reason });
      }
    }

    if (failed.length === 0) {
      this.logger.info(
        `[WeeklySettlement] Queued all 4 settlements for Season ${season}, Week ${week}: ${succeeded.join(', ')}`,
      );
      return;
    }

    // Partial failure is the dangerous case: 3/4 ticks land
    // but 1/4 silently doesn't. We log a single WARN line
    // naming the missing kinds so on-call can re-trigger the
    // missing one manually.
    this.logger.warn(
      `[WeeklySettlement] Partial enqueue for Season ${season}, Week ${week}. ` +
        `Succeeded: [${succeeded.join(', ')}]. ` +
        `Failed: [${failed.map((f) => `${f.kind} (${f.reason})`).join(', ')}]. ` +
        `Re-trigger the failed kinds manually.`,
    );
  }

  /**
   * Semi-weekly fan growth & emotion reversion tick.
   * Scheduled via BullMQ ('fan.semiweekly', Wednesday & Saturday 12:00 UTC).
   *
   * - Wed 12:00 UTC ('mid'): absorbs Tuesday matchday before Thursday home games.
   * - Sat 12:00 UTC ('end'): absorbs Thursday + Saturday matchdays before
   *   Sunday 00:00 season transitions and Monday 00:00 sponsorship settlement.
   *
   * Mon–Thu UTC map to 'mid' and Fri–Sun UTC map to 'end' so a delayed Wed
   * tick promoted on Thursday after downtime keeps the 'mid' business key
   * rather than colliding with Saturday's 'end' slot.
   */
  @CronLocked('settlement.fan.semiweekly', { ttlMs: 10 * 60_000 })
  async processFanSettlement(now: Date = new Date()) {
    if (isBeforeGameStart(now, this.gameStart)) return;

    const { season, week } = currentSeasonWeek(now, this.gameStart);
    const utcDay = now.getUTCDay();
    const slot: FanSettlementSlot =
      utcDay >= 1 && utcDay <= 4 ? 'mid' : 'end';
    const jobId = `fan-semiweekly-${season}-week${week}-${slot}`;

    await this.fanQueue.add(
      'process-all-fan',
      { season, week, slot },
      {
        jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: { age: 7 * 24 * 3600, count: 100 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    );

    this.logger.info(
      `[WeeklySettlement] Queued semi-weekly fan settlement for Season ${season}, Week ${week} (${slot})`,
    );
  }

  /**
   * Daily safety net for stadium construction.
   *
   * `processWeeklySettlement` is the only producer for the
   * `construction-settlement` queue, and it only fires on a Thursday 00:00
   * tick. Miss that minute — the process was down, the machine slept, a
   * deploy landed on the boundary — and an in-flight project stalls until the
   * NEXT Thursday, or forever if the job was never enqueued at all. That is
   * not hypothetical: the queue had received zero jobs in 11 weeks.
   *
   * The processor derives progress from `createdAt`, so an extra run is
   * idempotent (a project that is not due yet simply rewrites the same
   * `remainingWeeks`). The jobId carries the day, so one job per day at most.
   */
  @Cron('0 15 0 * * *', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })
  @CronLocked('settlement.construction.daily', { ttlMs: 10 * 60_000 })
  async constructionDailyCatchUp() {
    // Pre-open (2026-11-23): no weekly settlement before the opening Monday.
    if (isBeforeGameStart(new Date(), this.gameStart)) return;

    const { season, week } = currentSeasonWeek(new Date(), this.gameStart);
    const day = new Date().toISOString().slice(0, 10);

    await this.constructionQueue.add(
      'process-all-construction',
      { season, week },
      {
        jobId: `construction-daily-${season}-week${week}-${day}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: { age: 7 * 24 * 3600, count: 50 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    );

    this.logger.info(
      `[WeeklySettlement] Daily construction catch-up queued for Season ${season}, Week ${week}`,
    );
  }

  /**
   * Catch up on boot as well.
   *
   * A fixed-time cron is only as reliable as the process being alive at that
   * minute, and this machine is a dev box that gets restarted — the very
   * failure mode that stranded a 1-week expansion. Booting is the moment we
   * know a project may have missed days of ticks, so re-run the (idempotent)
   * construction settlement once there. Failure is logged, never fatal:
   * settlement must not block the whole service from starting.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.constructionDailyCatchUp();
    } catch (err) {
      this.logger.warn(
        `[WeeklySettlement] Construction catch-up on boot failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}

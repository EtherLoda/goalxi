import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  SCHEDULED_TICKS,
  ScheduledTickDefinition,
  ScheduledTickId,
} from './scheduled-ticks.constants';

export type EnsureSchedulerStatus =
  | 'created'
  | 'updated'
  | 'unchanged'
  | 'deferred-overdue';

/**
 * Registers or updates a BullMQ pattern-based Job Scheduler without
 * clobbering an overdue delayed job left over from server downtime.
 *
 * In BullMQ 5.65+, `upsertJobScheduler` with a cron `pattern` removes the
 * existing delayed job for `prevMillis` and schedules the NEXT future slot,
 * which would silently discard any tick missed while offline.
 */
export async function ensureJobScheduler(
  queue: Pick<Queue, 'getJobScheduler' | 'upsertJobScheduler'>,
  def: ScheduledTickDefinition,
  nowMs: number = Date.now(),
): Promise<EnsureSchedulerStatus> {
  const existing = await queue.getJobScheduler(def.id);

  if (existing) {
    const matches =
      existing.pattern === def.pattern &&
      existing.tz === def.tz &&
      existing.name === def.id;

    if (matches) {
      return 'unchanged';
    }

    if (typeof existing.next === 'number' && existing.next <= nowMs) {
      return 'deferred-overdue';
    }
  }

  await queue.upsertJobScheduler(
    def.id,
    { pattern: def.pattern, tz: def.tz },
    {
      name: def.id,
      data: { tickId: def.id },
      opts: {
        attempts: def.attempts,
        backoff: { type: 'exponential', delay: 60_000 },
        removeOnComplete: { age: 7 * 24 * 3600, count: 100 },
        removeOnFail: { age: 30 * 24 * 3600 },
      },
    },
  );

  return existing ? 'updated' : 'created';
}

@Injectable()
export class ScheduledTicksService implements OnApplicationBootstrap {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectQueue('scheduled-ticks')
    private readonly scheduledTicksQueue: Queue,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const counts: Record<EnsureSchedulerStatus, number> = {
      created: 0,
      updated: 0,
      unchanged: 0,
      'deferred-overdue': 0,
    };
    let failed = 0;
    const nowMs = Date.now();

    for (const def of SCHEDULED_TICKS) {
      try {
        const status = await ensureJobScheduler(
          this.scheduledTicksQueue,
          def,
          nowMs,
        );
        counts[status] += 1;
        if (status === 'deferred-overdue') {
          this.logger.warn(
            `[ScheduledTicks] Deferred schedule update for ${def.id} so overdue job runs first`,
          );
        }
      } catch (error) {
        failed += 1;
        this.logger.error(
          `[ScheduledTicks] Failed to ensure scheduler ${def.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }

    this.logger.info(
      `[ScheduledTicks] Boot sync complete (total=${SCHEDULED_TICKS.length}, ` +
        `created=${counts.created}, updated=${counts.updated}, ` +
        `unchanged=${counts.unchanged}, deferred=${counts['deferred-overdue']}, failed=${failed})`,
    );

    try {
      const registered = await this.scheduledTicksQueue.getJobSchedulers();
      const knownIds = new Set<string>(SCHEDULED_TICKS.map((t) => t.id));
      const unknownIds = registered
        .map((s) => s.key || s.id || s.name)
        .filter((id): id is string => Boolean(id) && !knownIds.has(id));

      if (unknownIds.length > 0) {
        this.logger.warn(
          `[ScheduledTicks] Unknown scheduler(s) remain in Redis: ${unknownIds.join(', ')}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `[ScheduledTicks] Could not inspect existing schedulers in Redis: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

export type { ScheduledTickId };

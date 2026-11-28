import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { GAME_SETTINGS } from '@goalxi/database';
import { Job, Queue } from 'bullmq';
import { AcademyReportService } from './academy-report.service';

export const ACADEMY_REPORT_SCHEDULER_ID = 'academy.weekly-report';
export const ACADEMY_REPORT_CRON = '0 9 * * 6';

/**
 * BullMQ Job Scheduler + worker for the Saturday 09:00 UTC academy report.
 *
 * Keeps `nextMillis` in Redis so a Saturday morning outage still triggers
 * delivery when the API boots back up (`AcademyReportService` dedupes via
 * `dedupeKey`, so extra runs in the same week are safe).
 */
@Injectable()
@Processor('academy-report', { concurrency: 1 })
export class AcademyReportScheduler
  extends WorkerHost
  implements OnApplicationBootstrap
{
  private readonly logger = new Logger(AcademyReportScheduler.name);

  constructor(
    @InjectQueue('academy-report')
    private readonly queue: Queue,
    private readonly academyReportService: AcademyReportService,
  ) {
    super();
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      const existing = await this.queue.getJobScheduler(
        ACADEMY_REPORT_SCHEDULER_ID,
      );
      if (existing) {
        const matches =
          existing.pattern === ACADEMY_REPORT_CRON &&
          existing.tz === GAME_SETTINGS.CRON_TIME_ZONE &&
          existing.name === ACADEMY_REPORT_SCHEDULER_ID;

        if (matches) {
          return;
        }

        if (typeof existing.next === 'number' && existing.next <= Date.now()) {
          this.logger.warn(
            `Deferred schedule update for ${ACADEMY_REPORT_SCHEDULER_ID} so overdue job runs first`,
          );
          return;
        }
      }

      await this.queue.upsertJobScheduler(
        ACADEMY_REPORT_SCHEDULER_ID,
        {
          pattern: ACADEMY_REPORT_CRON,
          tz: GAME_SETTINGS.CRON_TIME_ZONE,
        },
        {
          name: ACADEMY_REPORT_SCHEDULER_ID,
          data: {},
          opts: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 60_000 },
            removeOnComplete: { age: 7 * 24 * 3600, count: 50 },
            removeOnFail: { age: 30 * 24 * 3600 },
          },
        },
      );
    } catch (error) {
      this.logger.error(
        `Failed to register ${ACADEMY_REPORT_SCHEDULER_ID}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  async process(_job: Job): Promise<number> {
    return this.academyReportService.sendWeeklyReports();
  }
}

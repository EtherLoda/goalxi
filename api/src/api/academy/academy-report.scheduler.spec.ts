import { GAME_SETTINGS } from '@goalxi/database';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { Job } from 'bullmq';
import {
  ACADEMY_REPORT_CRON,
  ACADEMY_REPORT_SCHEDULER_ID,
  AcademyReportScheduler,
} from './academy-report.scheduler';
import { AcademyReportService } from './academy-report.service';

describe('AcademyReportScheduler', () => {
  const build = async () => {
    const queue = {
      getJobScheduler: jest.fn(),
      upsertJobScheduler: jest.fn(),
    };
    const reportService = {
      sendWeeklyReports: jest.fn().mockResolvedValue(3),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AcademyReportScheduler,
        { provide: getQueueToken('academy-report'), useValue: queue },
        { provide: AcademyReportService, useValue: reportService },
      ],
    }).compile();

    return {
      scheduler: moduleRef.get(AcademyReportScheduler),
      queue,
      reportService,
    };
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates the job scheduler when missing in Redis', async () => {
    const { scheduler, queue } = await build();
    queue.getJobScheduler.mockResolvedValue(undefined);
    queue.upsertJobScheduler.mockResolvedValue({ id: 'job-1' });

    await scheduler.onApplicationBootstrap();

    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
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
  });

  it('skips upsert when schedule matches (preserving overdue delayed job)', async () => {
    const { scheduler, queue } = await build();
    queue.getJobScheduler.mockResolvedValue({
      key: ACADEMY_REPORT_SCHEDULER_ID,
      name: ACADEMY_REPORT_SCHEDULER_ID,
      pattern: ACADEMY_REPORT_CRON,
      tz: GAME_SETTINGS.CRON_TIME_ZONE,
      next: Date.now() - 3_600_000,
    });

    await scheduler.onApplicationBootstrap();

    expect(queue.upsertJobScheduler).not.toHaveBeenCalled();
  });

  it('defers upsert when pattern changed and existing next is overdue', async () => {
    const { scheduler, queue } = await build();
    queue.getJobScheduler.mockResolvedValue({
      key: ACADEMY_REPORT_SCHEDULER_ID,
      name: ACADEMY_REPORT_SCHEDULER_ID,
      pattern: '0 8 * * 6',
      tz: GAME_SETTINGS.CRON_TIME_ZONE,
      next: Date.now() - 60_000,
    });

    await scheduler.onApplicationBootstrap();

    expect(queue.upsertJobScheduler).not.toHaveBeenCalled();
  });

  it('does not throw when Redis fails during bootstrap', async () => {
    const { scheduler, queue } = await build();
    queue.getJobScheduler.mockRejectedValue(new Error('redis unreachable'));

    await expect(scheduler.onApplicationBootstrap()).resolves.toBeUndefined();
  });

  it('delegates job processing to AcademyReportService.sendWeeklyReports', async () => {
    const { scheduler, reportService } = await build();
    const job = { id: 'job-1', name: ACADEMY_REPORT_SCHEDULER_ID } as Job;

    await expect(scheduler.process(job)).resolves.toBe(3);
    expect(reportService.sendWeeklyReports).toHaveBeenCalledTimes(1);
  });
});

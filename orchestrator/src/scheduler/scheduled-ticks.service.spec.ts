import { LOGGER_SERVICE } from '@goalxi/logger';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { SCHEDULED_TICKS, ScheduledTickDefinition } from './scheduled-ticks.constants';
import { ensureJobScheduler, ScheduledTicksService } from './scheduled-ticks.service';

describe('ScheduledTicksService', () => {
  const sampleDef: ScheduledTickDefinition = SCHEDULED_TICKS[0];

  describe('ensureJobScheduler', () => {
    it('creates a new scheduler when none exists in Redis', async () => {
      const queue = {
        getJobScheduler: jest.fn().mockResolvedValue(undefined),
        upsertJobScheduler: jest.fn().mockResolvedValue({ id: 'job-1' }),
      };

      const status = await ensureJobScheduler(queue, sampleDef, 1_700_000_000_000);

      expect(status).toBe('created');
      expect(queue.upsertJobScheduler).toHaveBeenCalledTimes(1);
      expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
        sampleDef.id,
        { pattern: sampleDef.pattern, tz: sampleDef.tz },
        {
          name: sampleDef.id,
          data: { tickId: sampleDef.id },
          opts: {
            attempts: sampleDef.attempts,
            backoff: { type: 'exponential', delay: 60_000 },
            removeOnComplete: { age: 7 * 24 * 3600, count: 100 },
            removeOnFail: { age: 30 * 24 * 3600 },
          },
        },
      );
    });

    it('returns unchanged without calling upsertJobScheduler even when next is overdue', async () => {
      const nowMs = 1_700_000_000_000;
      const queue = {
        getJobScheduler: jest.fn().mockResolvedValue({
          key: sampleDef.id,
          name: sampleDef.id,
          pattern: sampleDef.pattern,
          tz: sampleDef.tz,
          next: nowMs - 3_600_000, // missed 1 hour ago
        }),
        upsertJobScheduler: jest.fn(),
      };

      const status = await ensureJobScheduler(queue, sampleDef, nowMs);

      expect(status).toBe('unchanged');
      expect(queue.upsertJobScheduler).not.toHaveBeenCalled();
    });

    it('defers schedule update when pattern changed and existing next is overdue', async () => {
      const nowMs = 1_700_000_000_000;
      const queue = {
        getJobScheduler: jest.fn().mockResolvedValue({
          key: sampleDef.id,
          name: sampleDef.id,
          pattern: '0 9 * * 5',
          tz: sampleDef.tz,
          next: nowMs - 1_000,
        }),
        upsertJobScheduler: jest.fn(),
      };

      const status = await ensureJobScheduler(queue, sampleDef, nowMs);

      expect(status).toBe('deferred-overdue');
      expect(queue.upsertJobScheduler).not.toHaveBeenCalled();
    });

    it('updates scheduler when pattern changed and existing next is in the future', async () => {
      const nowMs = 1_700_000_000_000;
      const queue = {
        getJobScheduler: jest.fn().mockResolvedValue({
          key: sampleDef.id,
          name: sampleDef.id,
          pattern: '0 9 * * 5',
          tz: sampleDef.tz,
          next: nowMs + 60_000,
        }),
        upsertJobScheduler: jest.fn().mockResolvedValue({ id: 'job-2' }),
      };

      const status = await ensureJobScheduler(queue, sampleDef, nowMs);

      expect(status).toBe('updated');
      expect(queue.upsertJobScheduler).toHaveBeenCalledTimes(1);
    });
  });

  describe('onApplicationBootstrap', () => {
    it('syncs all schedulers, survives per-tick errors, and warns on unknown schedulers', async () => {
      const queue = {
        getJobScheduler: jest
          .fn()
          .mockRejectedValueOnce(new Error('redis timeout'))
          .mockResolvedValue(undefined),
        upsertJobScheduler: jest.fn().mockResolvedValue({ id: 'job' }),
        getJobSchedulers: jest.fn().mockResolvedValue([
          { key: SCHEDULED_TICKS[0].id, name: SCHEDULED_TICKS[0].id },
          { key: 'legacy.removed.tick', name: 'legacy.removed.tick' },
        ]),
      };
      const logger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      };

      const moduleRef = await Test.createTestingModule({
        providers: [
          ScheduledTicksService,
          { provide: LOGGER_SERVICE, useValue: logger },
          { provide: getQueueToken('scheduled-ticks'), useValue: queue },
        ],
      }).compile();

      const service = moduleRef.get(ScheduledTicksService);
      await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();

      expect(queue.getJobScheduler).toHaveBeenCalledTimes(SCHEDULED_TICKS.length);
      expect(queue.upsertJobScheduler).toHaveBeenCalledTimes(
        SCHEDULED_TICKS.length - 1,
      );
      expect(logger.error).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('legacy.removed.tick'),
      );
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining(`created=${SCHEDULED_TICKS.length - 1}`),
      );
    });
  });
});

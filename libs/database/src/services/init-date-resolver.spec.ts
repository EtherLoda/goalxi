import {
  computeSeasonWeekOneMonday,
  SYSTEM_CONFIG_INIT_DATE_KEY,
  SYSTEM_CONFIG_OPEN_DATE_KEY,
  resolveInitDate,
  resolveOpenDate,
} from './init-date-resolver';
import { SystemConfigEntity } from '../entities/system-config.entity';
import { startOfUtcDay } from '../utils/game-clock';

describe('init-date-resolver', () => {
  describe('computeSeasonWeekOneMonday', () => {
    it('lands on next-week Monday when init is mid-week', () => {
      // Wed 2026-09-09 → next Mon is Mon 2026-09-14 (5 days out)
      const init = new Date('2026-09-09T00:00:00Z');
      expect(computeSeasonWeekOneMonday(init).toISOString()).toBe(
        '2026-09-14T00:00:00.000Z',
      );
    });

    it('treats a Monday init date as the opening Monday itself', () => {
      // Mon 2026-09-07 is the opening: week 1 starts that day.
      const init = new Date('2026-09-07T00:00:00Z');
      expect(computeSeasonWeekOneMonday(init).toISOString()).toBe(
        '2026-09-07T00:00:00.000Z',
      );
    });

    it('lands on next-upcoming Monday when init is a Sunday', () => {
      // Sun 2026-09-13 → next Mon is Mon 2026-09-14 (1 day out)
      const init = new Date('2026-09-13T00:00:00Z');
      expect(computeSeasonWeekOneMonday(init).toISOString()).toBe(
        '2026-09-14T00:00:00.000Z',
      );
    });

    it('returns 00:00:00.000Z on the result', () => {
      const init = new Date('2026-09-09T13:45:30Z');
      const out = computeSeasonWeekOneMonday(init);
      expect(out.getUTCHours()).toBe(0);
      expect(out.getUTCMinutes()).toBe(0);
      expect(out.getUTCSeconds()).toBe(0);
      expect(out.getUTCMilliseconds()).toBe(0);
    });
  });

  describe('resolveInitDate', () => {
    it('reads system_config.init_date when present', async () => {
      const manager = {
        findOne: jest.fn().mockResolvedValue(
          Object.assign(new SystemConfigEntity(), {
            key: SYSTEM_CONFIG_INIT_DATE_KEY,
            value: '2026-09-09',
          }),
        ),
      } as any;
      const out = await resolveInitDate(manager, '2026-01-01');
      expect(out.toISOString()).toBe('2026-09-09T00:00:00.000Z');
    });

    it('falls back to env when the row is missing', async () => {
      // 2026-01-05 is a Monday — required by `resolveGameStart`'s
      // day-of-week guard (see game-clock.ts: `getUTCDay() !== 1`).
      // The pre-guard version of this test used '2026-01-01'
      // (Thursday); that input now throws.
      const manager = { findOne: jest.fn().mockResolvedValue(null) } as any;
      const out = await resolveInitDate(manager, '2026-01-05');
      expect(out).toEqual(startOfUtcDay(new Date('2026-01-05')));
    });

    it('falls back to env (today) when both row and env are missing', async () => {
      const manager = { findOne: jest.fn().mockResolvedValue(null) } as any;
      const out = await resolveInitDate(manager, undefined);
      // today at UTC midnight — assert by the shape, not the value
      expect(out.getUTCHours()).toBe(0);
    });
  });

  describe('resolveOpenDate', () => {
    it('reads system_config.open_date when present', async () => {
      const manager = {
        findOne: jest.fn().mockResolvedValue(
          Object.assign(new SystemConfigEntity(), {
            key: SYSTEM_CONFIG_OPEN_DATE_KEY,
            value: '2026-09-04',
          }),
        ),
      } as any;
      const out = await resolveOpenDate(manager);
      expect(out?.toISOString()).toBe('2026-09-04T00:00:00.000Z');
    });

    it('returns null when open_date row is missing', async () => {
      const manager = { findOne: jest.fn().mockResolvedValue(null) } as any;
      const out = await resolveOpenDate(manager);
      expect(out).toBeNull();
    });
  });
});

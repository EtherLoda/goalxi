import {
  nextMondayUtc,
  parseStrictIsoDate,
  resolveInitScheduleDates,
  thisMondayUtc,
} from './init-cli-dates';

describe('init-cli-dates', () => {
  describe('parseStrictIsoDate', () => {
    it('parses valid YYYY-MM-DD as UTC midnight', () => {
      const d = parseStrictIsoDate('2026-09-07');
      expect(d?.toISOString()).toBe('2026-09-07T00:00:00.000Z');
    });

    it('rejects calendar rollovers like 2026-02-30 and 2026-09-31', () => {
      expect(parseStrictIsoDate('2026-02-30')).toBeNull();
      expect(parseStrictIsoDate('2026-09-31')).toBeNull();
      expect(parseStrictIsoDate('2026-13-01')).toBeNull();
    });

    it('rejects local-timezone slash formats like 2026/09/07', () => {
      expect(parseStrictIsoDate('2026/09/07')).toBeNull();
      expect(parseStrictIsoDate('not-a-date')).toBeNull();
      expect(parseStrictIsoDate('')).toBeNull();
    });
  });

  describe('Monday helpers', () => {
    it('computes thisMondayUtc and nextMondayUtc from mid-week (Wed 2026-09-09)', () => {
      const wed = new Date('2026-09-09T12:00:00Z');
      expect(thisMondayUtc(wed).toISOString()).toBe('2026-09-07T00:00:00.000Z');
      expect(nextMondayUtc(wed).toISOString()).toBe('2026-09-14T00:00:00.000Z');
    });

    it('computes thisMondayUtc and nextMondayUtc from Monday (Mon 2026-09-07)', () => {
      const mon = new Date('2026-09-07T12:00:00Z');
      expect(thisMondayUtc(mon).toISOString()).toBe('2026-09-07T00:00:00.000Z');
      expect(nextMondayUtc(mon).toISOString()).toBe('2026-09-14T00:00:00.000Z');
    });

    it('computes thisMondayUtc and nextMondayUtc from Sunday (Sun 2026-09-13)', () => {
      const sun = new Date('2026-09-13T12:00:00Z');
      expect(thisMondayUtc(sun).toISOString()).toBe('2026-09-07T00:00:00.000Z');
      expect(nextMondayUtc(sun).toISOString()).toBe('2026-09-14T00:00:00.000Z');
    });
  });

  describe('resolveInitScheduleDates', () => {
    // Anchor "now" to Fri 2026-09-04 10:00 UTC
    const now = new Date('2026-09-04T10:00:00Z');

    it('derives upcoming Monday and 3-day Pre-Season when only --open-date (Friday) is given', () => {
      const res = resolveInitScheduleDates({
        openDateRaw: '2026-09-04',
        now,
      });
      expect(res).toEqual({
        ok: true,
        openDate: new Date('2026-09-04T00:00:00.000Z'),
        seasonStart: new Date('2026-09-07T00:00:00.000Z'),
        preSeasonDays: 3,
      });
    });

    it('supports explicit --open-date + --season-start (10-day Pre-Season)', () => {
      const res = resolveInitScheduleDates({
        openDateRaw: '2026-09-04',
        seasonStartRaw: '2026-09-14',
        now,
      });
      expect(res).toEqual({
        ok: true,
        openDate: new Date('2026-09-04T00:00:00.000Z'),
        seasonStart: new Date('2026-09-14T00:00:00.000Z'),
        preSeasonDays: 10,
      });
    });

    it('supports legacy --init-date alias and defaults openDate to today when future', () => {
      const res = resolveInitScheduleDates({
        initDateRaw: '2026-09-07',
        now,
      });
      expect(res).toEqual({
        ok: true,
        openDate: new Date('2026-09-04T00:00:00.000Z'),
        seasonStart: new Date('2026-09-07T00:00:00.000Z'),
        preSeasonDays: 3,
      });
    });

    it('supports next-monday and this-monday shortcuts', () => {
      const next = resolveInitScheduleDates({
        seasonStartRaw: 'next-monday',
        now,
      });
      expect(next).toEqual({
        ok: true,
        openDate: new Date('2026-09-04T00:00:00.000Z'),
        seasonStart: new Date('2026-09-07T00:00:00.000Z'),
        preSeasonDays: 3,
      });

      const current = resolveInitScheduleDates({
        seasonStartRaw: 'this-monday',
        now,
      });
      expect(current).toEqual({
        ok: true,
        openDate: new Date('2026-08-31T00:00:00.000Z'),
        seasonStart: new Date('2026-08-31T00:00:00.000Z'),
        preSeasonDays: 0,
      });
    });

    it('rejects non-Monday --season-start', () => {
      const res = resolveInitScheduleDates({
        seasonStartRaw: '2026-09-09',
        now,
      });
      expect(res.ok).toBe(false);
    });

    it('rejects --open-date after --season-start', () => {
      const res = resolveInitScheduleDates({
        openDateRaw: '2026-09-08',
        seasonStartRaw: '2026-09-07',
        now,
      });
      expect(res.ok).toBe(false);
    });

    it('rejects conflicting --season-start and --init-date', () => {
      const res = resolveInitScheduleDates({
        seasonStartRaw: '2026-09-07',
        initDateRaw: '2026-09-14',
        now,
      });
      expect(res.ok).toBe(false);
    });
  });
});

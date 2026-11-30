import { computeSeasonWeekOneMonday, startOfUtcDay } from '@goalxi/database';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T.*(?:Z|[+-]\d{2}:\d{2}))?$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Strictly parse an ISO `YYYY-MM-DD` (or timezone-qualified ISO timestamp)
 * into a UTC-midnight `Date`. Rejects:
 *   - silent calendar rollovers like `2026-02-30` (JS `Date` rolls to Mar 2)
 *   - slash/local-timezone formats like `2026/09/07` (shifts by a day in UTC+)
 */
export function parseStrictIsoDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  // If a full timestamp was provided, ensure JS can parse it cleanly too.
  if (trimmed.length > 10) {
    const full = new Date(trimmed);
    if (isNaN(full.getTime())) return null;
    return startOfUtcDay(full);
  }

  const d = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d;
}

/**
 * Resolve the Monday of the week containing `now` (UTC):
 * Mon → same day, Tue..Sun → previous Monday.
 */
export function thisMondayUtc(now: Date): Date {
  const today = startOfUtcDay(now);
  const dow = today.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const offset = dow === 0 ? -6 : 1 - dow;
  return new Date(today.getTime() + offset * MS_PER_DAY);
}

/**
 * Resolve the next upcoming Monday strictly AFTER `now`'s UTC date:
 * Mon → +7d, Tue → +6d, ..., Sun → +1d.
 */
export function nextMondayUtc(now: Date): Date {
  const today = startOfUtcDay(now);
  const dow = today.getUTCDay();
  const daysUntil = dow === 1 ? 7 : (8 - dow) % 7;
  return new Date(today.getTime() + daysUntil * MS_PER_DAY);
}

export interface ResolveScheduleInput {
  seasonStartRaw?: string;
  initDateRaw?: string;
  openDateRaw?: string;
  now?: Date;
}

export type ResolveScheduleResult =
  | {
      ok: true;
      seasonStart: Date;
      openDate: Date;
      preSeasonDays: number;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Resolve `(openDate, seasonStart)` from CLI flags:
 *   - `--season-start` (alias `--init-date`): S1W1 opening Monday (00:00 UTC).
 *     Accepts `YYYY-MM-DD`, `next-monday`, or `this-monday`.
 *   - `--open-date`: server opening date (any weekday, UTC midnight),
 *     must be <= `seasonStart`. Accepts `YYYY-MM-DD` or `today`.
 *
 * When only `--open-date` is given, `seasonStart` defaults to the upcoming
 * Monday (`computeSeasonWeekOneMonday(openDate)`), automatically creating a
 * Pre-Season window from `openDate` to Monday 00:00 UTC.
 * When only `--season-start` is given, `openDate` defaults to
 * `min(todayUtc, seasonStart)`.
 */
export function resolveInitScheduleDates(
  input: ResolveScheduleInput,
): ResolveScheduleResult {
  const now = input.now ?? new Date();
  const todayUtc = startOfUtcDay(now);

  const hasSeasonFlag = Boolean(input.seasonStartRaw?.trim());
  const hasInitFlag = Boolean(input.initDateRaw?.trim());
  if (
    hasSeasonFlag &&
    hasInitFlag &&
    input.seasonStartRaw!.trim() !== input.initDateRaw!.trim()
  ) {
    return {
      ok: false,
      error:
        'Cannot pass both --season-start and --init-date with different values (--init-date is a legacy alias for --season-start).',
    };
  }

  const rawSeason = input.seasonStartRaw?.trim() || input.initDateRaw?.trim();
  const rawOpen = input.openDateRaw?.trim();

  if (!rawSeason && !rawOpen) {
    return {
      ok: false,
      error:
        'Specify --season-start=<YYYY-MM-DD|next-monday|this-monday> (or --open-date=<YYYY-MM-DD|today>). Use --wipe-only if you only want to drop data.',
    };
  }

  let openDate: Date | null = null;
  if (rawOpen) {
    if (rawOpen.toLowerCase() === 'today') {
      openDate = todayUtc;
    } else {
      openDate = parseStrictIsoDate(rawOpen);
      if (!openDate) {
        return {
          ok: false,
          error: `--open-date=${rawOpen} is not a valid ISO date (expected YYYY-MM-DD or "today").`,
        };
      }
    }
  }

  let seasonStart: Date | null = null;
  if (rawSeason) {
    const lower = rawSeason.toLowerCase();
    if (lower === 'next-monday') {
      seasonStart = nextMondayUtc(now);
    } else if (lower === 'this-monday') {
      seasonStart = thisMondayUtc(now);
    } else {
      seasonStart = parseStrictIsoDate(rawSeason);
      if (!seasonStart) {
        return {
          ok: false,
          error: `--season-start=${rawSeason} is not a valid ISO date (expected YYYY-MM-DD, "next-monday", or "this-monday").`,
        };
      }
    }
    if (seasonStart.getUTCDay() !== 1) {
      return {
        ok: false,
        error:
          `--season-start=${rawSeason} is not a Monday. ` +
          'Season 1 Week 1 must start on a Monday (00:00 UTC). ' +
          'To open mid-week with a Pre-Season window, pass --open-date=YYYY-MM-DD instead.',
      };
    }
  } else if (openDate) {
    // Only --open-date provided: anchor season 1 to the upcoming Monday.
    seasonStart = computeSeasonWeekOneMonday(openDate);
  }

  if (!seasonStart) {
    return {
      ok: false,
      error: 'Unable to resolve season start date.',
    };
  }

  if (!openDate) {
    // Only --season-start provided: if seasonStart is in the future,
    // pre-season begins today; otherwise openDate coincides with seasonStart.
    openDate =
      todayUtc.getTime() < seasonStart.getTime() ? todayUtc : seasonStart;
  }

  if (openDate.getTime() > seasonStart.getTime()) {
    return {
      ok: false,
      error:
        `--open-date (${openDate.toISOString().slice(0, 10)}) cannot be after ` +
        `--season-start (${seasonStart.toISOString().slice(0, 10)}).`,
    };
  }

  const preSeasonDays = Math.round(
    (seasonStart.getTime() - openDate.getTime()) / MS_PER_DAY,
  );
  return {
    ok: true,
    seasonStart,
    openDate,
    preSeasonDays,
  };
}

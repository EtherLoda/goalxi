import { useGameStore } from "@/stores/gameStore";

/**
 * All client-side date/time formatting should go through these
 * helpers. They read the timezone off the `gameStore` so a single
 * `SiteTimezoneForm` change propagates everywhere a time is shown
 * (match kickoff, notification timestamps, finance ledger) without
 * touching the call sites.
 *
 * Server-rendered text (email templates, notification bodies,
 * orchestrator cron logs) is NOT switched to the user's timezone —
 * the decision in `snappy-proud-penguin.md` is "FE only".
 *
 * The helpers take a `locale` argument rather than reading
 * `useRouter()` so they work outside React components too (e.g.
 * inside a `Intl.RelativeTimeFormat` update loop in a Zustand
 * listener).
 */

const FALLBACK_TZ = "UTC";

function readTimezone(): string {
    // `getState()` is the non-hook read path so this works inside
    // callbacks / event handlers / setIntervals that don't have
    // a React render context.
    return useGameStore.getState().timezone || FALLBACK_TZ;
}

export interface FormatOptions {
    /** BCP-47 locale code (e.g. `'en'`, `'zh'`). */
    locale: string;
    /** Override the timezone for a single call; defaults to the
     *  current `gameStore.timezone`. Mostly used by tests. */
    timeZone?: string;
}

/**
 * Format a date as a localised date+time string in the user's
 * current timezone. Example output:
 *   `8/17/2026, 1:49 PM` (en, Asia/Shanghai)
 *   `2026/8/17 13:49`   (zh, Asia/Shanghai)
 */
export function formatDatetime(value: Date | string, opts: FormatOptions): string {
    const d = typeof value === "string" ? new Date(value) : value;
    return new Intl.DateTimeFormat(opts.locale, {
        timeZone: opts.timeZone ?? readTimezone(),
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
    }).format(d);
}

/** Date only (e.g. for a season/week badge). */
export function formatDate(value: Date | string, opts: FormatOptions): string {
    const d = typeof value === "string" ? new Date(value) : value;
    return new Intl.DateTimeFormat(opts.locale, {
        timeZone: opts.timeZone ?? readTimezone(),
        year: "numeric",
        month: "short",
        day: "numeric",
    }).format(d);
}

/**
 * Format a club's founding date as an exact calendar date (`managerSince`, i.e.
 * when the manager registered/claimed the club). Falls back to `foundedYear`
 * for BOT clubs (which have `managerSince === null`).
 */
export function formatFoundedDate(
    managerSince: Date | string | null | undefined,
    foundedYear: number | null | undefined,
    opts: FormatOptions,
): string | null {
    if (managerSince) {
        return formatDate(managerSince, opts);
    }
    if (foundedYear != null) {
        return String(foundedYear);
    }
    return null;
}

/** Time only. */
export function formatTime(value: Date | string, opts: FormatOptions): string {
    const d = typeof value === "string" ? new Date(value) : value;
    return new Intl.DateTimeFormat(opts.locale, {
        timeZone: opts.timeZone ?? readTimezone(),
        hour: "numeric",
        minute: "2-digit",
    }).format(d);
}

/**
 * Wall-clock time with seconds, for the live header clock.
 *
 * Forced to 24-hour output so the string keeps a fixed width — a
 * per-second value that flips between "9:07:03 AM" and "10:07:03 AM"
 * makes the header jitter. The timezone comes from `opts.timeZone`
 * (the header pins `Asia/Shanghai`: the game's canonical clock is
 * Beijing time, UTC+8).
 */
export function formatClock(value: Date | string, opts: FormatOptions): string {
    const d = typeof value === "string" ? new Date(value) : value;
    return new Intl.DateTimeFormat(opts.locale, {
        timeZone: opts.timeZone ?? readTimezone(),
        hourCycle: "h23",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    }).format(d);
}

/**
 * React-friendly read of the active timezone. Subscribes to the
 * store so consumers re-render when the user switches timezones
 * via `SiteTimezoneForm`.
 */
export function useTimezone(): string {
    return useGameStore((s) => s.timezone || FALLBACK_TZ);
}

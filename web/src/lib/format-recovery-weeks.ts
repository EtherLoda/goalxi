/**
 * Convert a recovery estimate in days to a coarse "N week(s)" bucket for UI display.
 *
 * User contract: 1 day → 1 week, 5 days → 1 week, 13 days → 2 weeks.
 * Anything below 1 day (i.e. the player is already recovered) is treated as 1
 * so a single defensive fallback exists; the caller is expected to not
 * render a badge for fully healed players.
 */
export function formatRecoveryWeeks(days: number): number {
  if (!Number.isFinite(days) || days <= 0) return 1;
  return Math.max(1, Math.round(days / 7));
}

export interface RecoveryEstimate {
  unit: "days" | "weeks";
  value: number;
}

/**
 * Convert a recovery estimate in days into a human-friendly display unit:
 * - Less than 7 days (1–6 days) → days, so 1–2 days remaining isn't displayed as "1 week".
 * - 7 days or more → rounded weeks (`Math.round(days / 7)`).
 * - Non-positive / non-finite defensive fallback → 1 day.
 */
export function getRecoveryEstimate(days: number): RecoveryEstimate {
  if (!Number.isFinite(days) || days <= 0) {
    return { unit: "days", value: 1 };
  }
  const roundedDays = Math.max(1, Math.round(days));
  if (roundedDays < 7) {
    return { unit: "days", value: roundedDays };
  }
  return { unit: "weeks", value: Math.max(1, Math.round(roundedDays / 7)) };
}

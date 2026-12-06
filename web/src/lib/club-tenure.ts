/** One season-year in game days (11 weeks × 7 days, matching GAME_SETTINGS.DAYS_PER_YEAR). */
export const DAYS_PER_SEASON = 77;

export interface ClubTenure {
  seasons: number;
  days: number;
  totalDays: number;
}

/**
 * Split whole game-days at a club into `(seasons, days)` for display.
 * Mirrors how GoalXI displays player ages (`{y}岁{d}天` / `{y}y {d}d`).
 */
export function splitClubTenure(daysAtClub: number): ClubTenure {
  const totalDays =
    Number.isFinite(daysAtClub) && daysAtClub > 0 ? Math.floor(daysAtClub) : 0;
  const seasons = Math.floor(totalDays / DAYS_PER_SEASON);
  const days = totalDays - seasons * DAYS_PER_SEASON;
  return { seasons, days, totalDays };
}

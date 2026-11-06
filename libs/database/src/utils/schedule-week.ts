import { LessThanOrEqual, Repository } from 'typeorm';
import { MatchEntity } from '../entities/match.entity';

/**
 * The season/week the fixture list has actually reached.
 *
 * `currentSeasonWeek()` (game-clock.ts) answers a different question: it
 * projects the calendar anchor forward, so it is only right when
 * `GAME_START_DATE` is configured and in step with the schedule.
 *
 * This helper reads the schedule instead: the week of the latest fixture whose
 * kick-off is already in the past. That is the week a player is living in, and
 * therefore the week an expense or income belongs to.
 *
 * Do NOT use `MAX(match.week)` for this. The generator writes the whole season
 * up front, so `MAX(week)` is pinned at the LAST week from day one: a stadium
 * expansion paid in the opener of a 10-week season was stamped `week 10`,
 * ten weeks away from the match that same afternoon (which correctly said
 * `week 1`, because it reads its own row).
 *
 * Falls back to season 1 / week 1 before the opener has kicked off.
 */
export async function scheduleSeasonWeek(
  matchRepo: Repository<MatchEntity>,
  now: Date = new Date(),
): Promise<{ season: number; week: number }> {
  const latest = await matchRepo.findOne({
    where: { scheduledAt: LessThanOrEqual(now) },
    order: { scheduledAt: 'DESC' },
  });

  if (!latest) return { season: 1, week: 1 };

  return { season: latest.season, week: latest.week };
}

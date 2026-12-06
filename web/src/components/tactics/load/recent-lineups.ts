import { api } from '@/lib/api';
import { hydrateTactics } from '../api-helpers';
import type { HydratePayload } from '../use-tactics-state';

/**
 * How many past matches the 加载 step offers. The user asked for 就近5场 —
 * recent enough to still resemble the current squad, few enough that the
 * list fits one screen without a scroller.
 */
export const RECENT_LINEUP_LIMIT = 5;

export interface RecentLineup {
  matchId: number;
  /** Kickoff of the past match, used for the date label and the ordering. */
  playedAt: string;
  opponentName: string;
  home: boolean;
  /** `null` for a walkover / a match with no scoreline recorded. */
  score: string | null;
  formation: string;
  payload: HydratePayload;
}

/**
 * Last N completed matches of a team, each with the tactics that team
 * actually fielded in it.
 *
 * Two round trips by design: the list endpoint does not carry tactics, and
 * `GET /matches/:id/tactics` is per match. The per-match lookups run in
 * parallel and a single failure drops that entry instead of the whole list —
 * one unreadable old match should not hide the other four.
 */
export async function fetchRecentLineups(
  teamId: number,
  currentMatchId: number | string,
  limit = RECENT_LINEUP_LIMIT,
  isYouth = false,
): Promise<RecentLineup[]> {
  const res = await api.matches.getByTeam(teamId, {
    status: 'completed',
    isYouth,
  });
  const past = res.data
    .filter((m) => String(m.id) !== String(currentMatchId))
    // Newest first: the list endpoint makes no ordering promise.
    .sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime())
    .slice(0, limit);

  const entries = await Promise.all(
    past.map(async (match): Promise<RecentLineup | null> => {
      try {
        const tacticsRes = await api.matches.getTactics(match.id);
        const tactics =
          tacticsRes.homeTactics?.teamId === teamId
            ? tacticsRes.homeTactics
            : tacticsRes.awayTactics?.teamId === teamId
              ? tacticsRes.awayTactics
              : null;
        // A completed match whose tactics row is missing (older data, or the
        // match was never set up through the editor) carries no lineout.
        if (!tactics) return null;
        const home = match.homeTeamId === teamId;
        const score =
          match.homeScore !== null && match.awayScore !== null
            ? `${match.homeScore}-${match.awayScore}`
            : null;
        return {
          matchId: match.id,
          playedAt: match.scheduledAt,
          opponentName: home ? match.awayTeam?.name ?? '' : match.homeTeam?.name ?? '',
          home,
          score,
          formation: tactics.formation,
          payload: hydrateTactics(tactics),
        };
      } catch {
        return null;
      }
    }),
  );

  return entries.filter((e): e is RecentLineup => e !== null);
}

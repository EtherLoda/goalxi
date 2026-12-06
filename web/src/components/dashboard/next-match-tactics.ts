import type { Match } from "@/lib/api";
import { getMatchLockInfo } from "@/lib/match-lock";

export type NextMatchTacticsState = "locked" | "submitted" | "pending";

type MatchTacticsSlice = Pick<
  Match,
  | "homeTeamId"
  | "awayTeamId"
  | "status"
  | "scheduledAt"
  | "tacticsLocked"
  | "homeTacticsSet"
  | "awayTacticsSet"
>;

/**
 * Resolves the dashboard next-match card's tactics status for `teamId`.
 *
 * The card previously only checked `match.tacticsLocked`, which only flips
 * when the pre-match lock window closes (30 min before kickoff). Submitting
 * tactics ahead of time populates `homeTacticsSet` / `awayTacticsSet` instead,
 * so managers saw "Pending tactics" even right after saving a lineup.
 */
export function getNextMatchTacticsState(
  match: MatchTacticsSlice,
  teamId: number | null | undefined,
  nowMs: number = Date.now(),
): NextMatchTacticsState {
  if (
    match.tacticsLocked ||
    getMatchLockInfo(match.status, match.scheduledAt, nowMs).isLocked
  ) {
    return "locked";
  }

  const submitted =
    teamId != null &&
    (match.homeTeamId === teamId
      ? Boolean(match.homeTacticsSet)
      : match.awayTeamId === teamId
        ? Boolean(match.awayTacticsSet)
        : false);

  return submitted ? "submitted" : "pending";
}

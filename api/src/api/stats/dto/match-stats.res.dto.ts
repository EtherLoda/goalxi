import { MatchTeamStatsEntity } from '@goalxi/database';

/**
 * Numbers derived from the event stream rather than from `match_team_stats`.
 *
 * Only fields the simulator actually produces live here. `xG` used to sit in
 * this class, computed from `event.data.quality` / `event.data.shotQuality` —
 * keys the engine never writes, so it was 0.00 for every match in the
 * database (483 shot and goal events, zero carrying either key). Pass
 * accuracy had the same problem one layer down: it divided
 * `passes_completed` by `passes_attempted`, and both columns are 0 on all 192
 * rows.
 *
 * Neither is coming back until the engine records the underlying events. A
 * consumer that finds these fields missing must not re-derive them from the
 * zeros still sitting in the raw stats table.
 */
export class ComputedTeamStats {
  goals: number = 0;
  saves: number = 0;
  tackles: number = 0;
  interceptions: number = 0;
  clearances: number = 0;
}

export class MatchStatsResDto {
  matchId!: string;
  homeTeamStats!: MatchTeamStatsEntity;
  awayTeamStats!: MatchTeamStatsEntity;
  homeComputed!: ComputedTeamStats;
  awayComputed!: ComputedTeamStats;
}

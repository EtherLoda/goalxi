import { Expose, Type } from 'class-transformer';

/**
 * One line of a player board (goals, assists, saves).
 *
 * `appearances` travels with the value because a top scorer with 9 goals in
 * 18 games and one with 9 in 6 are different stories, and the page has room
 * for the smaller number next to the bigger one.
 */
export class LeagueBoardEntryDto {
  @Expose()
  playerId: number;

  @Expose()
  name: string;

  @Expose()
  position: string | null;

  /** Current club. Null for a free agent who scored earlier in the season. */
  @Expose()
  teamId: number | null;

  @Expose()
  teamName: string | null;

  /** The metric this board is ranked by. */
  @Expose()
  value: number;

  @Expose()
  appearances: number;

  /** True when the player has been released / retired (profile no longer accessible). */
  @Expose()
  isReleased?: boolean;
}

/**
 * The boards a season can be read through.
 *
 * `cards` is still served so an old link keeps working, but the page stopped
 * drawing it: a discipline board answers "who is dirty", which is not the
 * question a manager asks of a season — tackles replaced it.
 */
export type LeagueBoardMetric =
  | 'goals'
  | 'assists'
  | 'saves'
  | 'tackles'
  | 'cards';


/** Discipline board row: both card colours on one line. */
export class LeagueCardEntryDto {
  @Expose()
  playerId: number;

  @Expose()
  name: string;

  @Expose()
  position: string | null;

  @Expose()
  teamId: number | null;

  @Expose()
  teamName: string | null;

  @Expose()
  yellow: number;

  @Expose()
  red: number;

  @Expose()
  isReleased?: boolean;
}

/**
 * One club's season, aggregated over its completed league matches.
 *
 * `shots` and `fouls` are per-match averages (a manager reads "we average 11
 * shots", not "we took 66 shots"); `possession` and `conversion` are ratios in
 * 0..1. A ratio whose denominator is zero is `null`, never 0 — the page prints
 * an em dash for it, because "0% of zero shots" is not a fact about the team.
 *
 * Pass accuracy is deliberately absent: the simulator does not count passes,
 * so the column could only ever be a dash. Add it back when the engine records
 * them, not before.
 */
export class LeagueTeamStatsRowDto {
  @Expose()
  teamId: number;

  @Expose()
  name: string;

  @Expose()
  played: number;

  @Expose()
  goalsFor: number;

  @Expose()
  goalsAgainst: number;

  @Expose()
  possession: number | null;

  @Expose()
  shots: number | null;

  @Expose()
  shotsOnTarget: number | null;

  @Expose()
  conversion: number | null;

  @Expose()
  fouls: number | null;

  /**
   * Season totals, not per-match averages — `match_team_stats` carries no
   * assists or tackles, so these are summed from the players' season rows.
   */
  @Expose()
  assists: number;

  @Expose()
  tackles: number;

  @Expose()
  yellow: number;

  @Expose()
  red: number;

  @Expose()
  isReleased?: boolean;
}

/** A match that holds a record, with the names needed to read it at a glance. */
export class LeagueRecordMatchDto {
  @Expose()
  matchId: number;

  @Expose()
  homeTeamName: string;

  @Expose()
  awayTeamName: string;

  @Expose()
  homeScore: number;

  @Expose()
  awayScore: number;
}

/** Highest-attendance match. Same row as above plus the number that won it. */
export class LeagueAttendanceRecordDto extends LeagueRecordMatchDto {
  @Expose()
  attendance: number;
}

/** Fastest / latest goal: who scored it and when. */
export class LeagueGoalRecordDto {
  @Expose()
  matchId: number;

  @Expose()
  playerName: string;

  @Expose()
  minute: number;

  @Expose()
  second: number;
}

export class LeagueStatsRecordsDto {
  /** Largest winning margin this season, then the highest-scoring one. */
  @Expose()
  @Type(() => LeagueRecordMatchDto)
  biggestWin: LeagueRecordMatchDto | null;

  /** Most goals in a single match, both sides counted. */
  @Expose()
  @Type(() => LeagueRecordMatchDto)
  mostGoals: LeagueRecordMatchDto | null;

  @Expose()
  @Type(() => LeagueGoalRecordDto)
  fastestGoal: LeagueGoalRecordDto | null;

  /** Last goal of any match, stoppage time included. */
  @Expose()
  @Type(() => LeagueGoalRecordDto)
  latestGoal: LeagueGoalRecordDto | null;

  @Expose()
  @Type(() => LeagueAttendanceRecordDto)
  topAttendance: LeagueAttendanceRecordDto | null;
}

export class LeagueLeaderboardsDto {
  @Expose()
  @Type(() => LeagueBoardEntryDto)
  goals: LeagueBoardEntryDto[];

  @Expose()
  @Type(() => LeagueBoardEntryDto)
  assists: LeagueBoardEntryDto[];

  @Expose()
  @Type(() => LeagueBoardEntryDto)
  saves: LeagueBoardEntryDto[];

  @Expose()
  @Type(() => LeagueBoardEntryDto)
  tackles: LeagueBoardEntryDto[];
}

/** Card totals across the season, and how often players went off injured. */
export class LeagueDisciplineDto {
  @Expose()
  yellow: number;

  @Expose()
  red: number;

  @Expose()
  injuries: number;
}

/**
 * Everything the league data page draws, in one response.
 *
 * One request rather than six: every block is scoped by the same
 * `(league, season)` pair, and a page that fans out five calls can render
 * half of itself on a stale season when the user switches the selector.
 */
export class LeagueStatsResDto {
  /** The season the numbers below actually describe. */
  @Expose()
  season: number;

  /**
   * Seasons that have played matches, newest first, for the page's selector.
   *
   * This is a different question from "what season is it": the selector lists
   * what can be *looked at*, which includes archived seasons that the game
   * clock has already left behind.
   */
  @Expose()
  seasons: number[];

  @Expose()
  @Type(() => LeagueLeaderboardsDto)
  leaderboards: LeagueLeaderboardsDto;

  @Expose()
  @Type(() => LeagueTeamStatsRowDto)
  teams: LeagueTeamStatsRowDto[];

  @Expose()
  @Type(() => LeagueStatsRecordsDto)
  records: LeagueStatsRecordsDto;

  @Expose()
  @Type(() => LeagueDisciplineDto)
  discipline: LeagueDisciplineDto;
}

/**
 * One board, fully listed — what the "see all" link on the summary page opens.
 *
 * The summary page ships the top ten of each board because that is what fits
 * on a card. This response carries the whole list (capped, see the controller)
 * for the season the caller asked for, plus the same `seasons` selector array
 * so the standalone page does not need a second request to fill its dropdown.
 *
 * `entries` is used by goals/assists/saves and `cardEntries` by the discipline
 * board; exactly one of them is populated, chosen by `metric`. Two arrays
 * rather than one with optional fields because a card row is two numbers of
 * different colours, not a ranking value with an appearance count.
 */
export class LeagueBoardResDto {
  @Expose()
  season: number;

  @Expose()
  seasons: number[];

  @Expose()
  metric: LeagueBoardMetric;

  @Expose()
  @Type(() => LeagueBoardEntryDto)
  entries: LeagueBoardEntryDto[];

  @Expose()
  @Type(() => LeagueCardEntryDto)
  cardEntries: LeagueCardEntryDto[];

  /**
   * How many players qualified for this board in this season — the length of
   * the list the caller is not seeing when their `limit` is smaller.
   */
  @Expose()
  total: number;
}

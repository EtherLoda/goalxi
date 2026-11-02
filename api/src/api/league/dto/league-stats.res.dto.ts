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
  teamId: string | null;

  @Expose()
  teamName: string | null;

  /** The metric this board is ranked by. */
  @Expose()
  value: number;

  @Expose()
  appearances: number;
}

/** Discipline board row: both card colours on one line. */
export class LeagueCardEntryDto {
  @Expose()
  playerId: number;

  @Expose()
  name: string;

  @Expose()
  position: string | null;

  @Expose()
  teamId: string | null;

  @Expose()
  teamName: string | null;

  @Expose()
  yellow: number;

  @Expose()
  red: number;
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
  teamId: string;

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

  @Expose()
  yellow: number;

  @Expose()
  red: number;
}

/** A match that holds a record, with the names needed to read it at a glance. */
export class LeagueRecordMatchDto {
  @Expose()
  matchId: string;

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
  matchId: string;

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
  @Type(() => LeagueCardEntryDto)
  cards: LeagueCardEntryDto[];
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

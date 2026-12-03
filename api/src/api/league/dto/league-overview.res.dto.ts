import { MatchStatus, MatchType } from '@goalxi/database';
import { Expose, Type } from 'class-transformer';
import { LeagueContextResDto } from './league-context.res.dto';
import { LeagueStandingResDto } from './league-standing.res.dto';
import { LeagueResDto } from './league.res.dto';

export class LeagueMatchTeamRefDto {
  @Expose()
  id: number;

  @Expose()
  name: string;
}

export class LeagueMatchSummaryDto {
  @Expose()
  id: number;

  @Expose()
  leagueId: number;

  @Expose()
  season: number;

  @Expose()
  week: number;

  @Expose()
  round: number | null;

  @Expose()
  status: MatchStatus;

  @Expose()
  type: MatchType;

  @Expose()
  scheduledAt: string;

  @Expose()
  homeScore: number | null;

  @Expose()
  awayScore: number | null;

  @Expose()
  currentMinute?: number | null;

  @Expose()
  @Type(() => LeagueMatchTeamRefDto)
  homeTeam: LeagueMatchTeamRefDto;

  @Expose()
  @Type(() => LeagueMatchTeamRefDto)
  awayTeam: LeagueMatchTeamRefDto;
}

export class LeagueSeasonProgressDto {
  @Expose()
  season: number;

  @Expose()
  week: number;

  @Expose()
  current: number;

  @Expose()
  total: number;

  @Expose()
  completed: number;
}

export class LeagueOverviewResDto {
  @Expose()
  @Type(() => LeagueResDto)
  league: LeagueResDto;

  @Expose()
  @Type(() => LeagueContextResDto)
  context: LeagueContextResDto;

  @Expose()
  @Type(() => LeagueStandingResDto)
  standings: LeagueStandingResDto[];

  @Expose()
  @Type(() => LeagueSeasonProgressDto)
  progress: LeagueSeasonProgressDto;

  @Expose()
  lastMatchweek: number | null;

  @Expose()
  nextMatchweek: number | null;

  @Expose()
  lastRound: number | null;

  @Expose()
  nextRound: number | null;

  @Expose()
  @Type(() => LeagueMatchSummaryDto)
  lastMatchday: LeagueMatchSummaryDto[];

  @Expose()
  @Type(() => LeagueMatchSummaryDto)
  nextMatchday: LeagueMatchSummaryDto[];

  @Expose()
  hasLiveMatch: boolean;
}

export class LeagueFixturesResDto {
  @Expose()
  @Type(() => LeagueResDto)
  league: LeagueResDto;

  @Expose()
  season: number;

  @Expose()
  hasLiveMatch: boolean;

  @Expose()
  @Type(() => LeagueMatchSummaryDto)
  matches: LeagueMatchSummaryDto[];
}

import { Expose } from 'class-transformer';

export class CompetitionStatsEntryDto {
  @Expose()
  playerId!: number;

  @Expose()
  playerName!: string;

  @Expose()
  teamId!: number;

  @Expose()
  teamName!: string;

  @Expose()
  goals!: number;

  @Expose()
  assists!: number;

  @Expose()
  tackles!: number;

  @Expose()
  yellowCards!: number;

  @Expose()
  redCards!: number;

  @Expose()
  appearances!: number;

  @Expose()
  starts!: number;

  @Expose()
  isReleased?: boolean;
}

export class LeaderboardResDto {
  @Expose()
  leagueId!: number;

  @Expose()
  season!: number;

  @Expose()
  type!: 'goals' | 'assists' | 'tackles';

  @Expose()
  entries!: CompetitionStatsEntryDto[];
}

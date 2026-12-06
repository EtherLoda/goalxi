import { ApiProperty } from '@nestjs/swagger';
import { Expose, Type } from 'class-transformer';

/**
 * Public club summary — the club page's entire data contract.
 *
 * Deliberately NOT `TeamResDto`. That DTO is the owner's view of the
 * entity and carries `userId`, `benchConfig`, `staminaTrainingIntensity`
 * and `eloRating`; three of those are private planning state and one is
 * a hidden rating the game never shows (plan D9). A public page must
 * never be built on a shape that already leaks them.
 *
 * The manager block exposes the manager id because manager profiles are
 * public by design (plan D1/D2) — that is an identity, not a credential.
 */
export class TeamSummaryLeagueDto {
  @Expose()
  @ApiProperty()
  id: number;

  @Expose()
  @ApiProperty()
  name: string;

  @Expose()
  @ApiProperty()
  tier: number;

  @Expose()
  @ApiProperty()
  tierDivision: number;

  @Expose()
  @ApiProperty()
  country: string;
}

export class TeamSummaryManagerDto {
  @Expose()
  @ApiProperty()
  id: string;

  @Expose()
  @ApiProperty({ nullable: true })
  name: string | null;

  @Expose()
  @ApiProperty({ nullable: true })
  avatarUrl: string | null;
}

export class TeamSummaryStadiumDto {
  @Expose()
  @ApiProperty({ required: false })
  id?: number;

  @Expose()
  @ApiProperty()
  name: string;

  @Expose()
  @ApiProperty()
  capacity: number;
}

export class TeamSummaryFansDto {
  @Expose()
  @ApiProperty()
  totalFans: number;
}

export class TeamSummaryStandingDto {
  @Expose()
  @ApiProperty()
  season: number;

  @Expose()
  @ApiProperty()
  position: number;

  @Expose()
  @ApiProperty()
  played: number;

  @Expose()
  @ApiProperty()
  wins: number;

  @Expose()
  @ApiProperty()
  draws: number;

  @Expose()
  @ApiProperty()
  losses: number;

  @Expose()
  @ApiProperty()
  goalsFor: number;

  @Expose()
  @ApiProperty()
  goalsAgainst: number;

  @Expose()
  @ApiProperty()
  goalDifference: number;

  @Expose()
  @ApiProperty()
  points: number;
}

export class TeamSummaryMatchDto {
  @Expose()
  @ApiProperty()
  id: number;

  @Expose()
  @ApiProperty()
  opponentId: number;

  @Expose()
  @ApiProperty()
  opponentName: string;

  @Expose()
  @ApiProperty()
  isHome: boolean;

  @Expose()
  @ApiProperty()
  goalsFor: number;

  @Expose()
  @ApiProperty()
  goalsAgainst: number;

  @Expose()
  @ApiProperty({ enum: ['W', 'D', 'L'] })
  result: 'W' | 'D' | 'L';

  @Expose()
  @ApiProperty()
  scheduledAt: Date;

  @Expose()
  @ApiProperty({ required: false })
  type?: string;
}

export class TeamSummaryTrophyDto {
  @Expose()
  @ApiProperty()
  id: string;

  @Expose()
  @ApiProperty({ enum: ['league', 'cup'] })
  kind: 'league' | 'cup';

  @Expose()
  @ApiProperty()
  season: number;

  @Expose()
  @ApiProperty()
  title: string;

  @Expose()
  @ApiProperty({ nullable: true })
  tier: number | null;

  @Expose()
  @ApiProperty({ enum: ['champion', 'runner_up'] })
  placement: 'champion' | 'runner_up';
}

export class TeamSummarySeasonHistoryDto {
  @Expose()
  @ApiProperty()
  season: number;

  @Expose()
  @ApiProperty()
  leagueId: number;

  @Expose()
  @ApiProperty()
  leagueName: string;

  @Expose()
  @ApiProperty()
  leagueTier: number;

  @Expose()
  @ApiProperty()
  finalPosition: number;

  @Expose()
  @ApiProperty()
  points: number;

  @Expose()
  @ApiProperty()
  wins: number;

  @Expose()
  @ApiProperty()
  draws: number;

  @Expose()
  @ApiProperty()
  losses: number;

  @Expose()
  @ApiProperty()
  goalsFor: number;

  @Expose()
  @ApiProperty()
  goalsAgainst: number;

  @Expose()
  @ApiProperty()
  promoted: boolean;

  @Expose()
  @ApiProperty()
  relegated: boolean;

  @Expose()
  @ApiProperty({ nullable: true })
  recordedAt: string | null;
}

export class TeamSummaryResDto {
  @Expose()
  @ApiProperty()
  id: number;

  @Expose()
  @ApiProperty()
  name: string;

  @Expose()
  @ApiProperty()
  shortCode: string;

  @Expose()
  @ApiProperty()
  country: string;

  @Expose()
  @ApiProperty({ nullable: true })
  province: string | null;

  @Expose()
  @ApiProperty({ nullable: true })
  foundedYear: number | null;

  @Expose()
  @ApiProperty({ nullable: true })
  @Type(() => Date)
  managerSince: Date | null;

  @Expose()
  @ApiProperty({ nullable: true })
  bio: string | null;

  @Expose()
  @ApiProperty()
  isBot: boolean;

  @Expose()
  @ApiProperty()
  logoUrl: string;

  @Expose()
  @ApiProperty()
  jerseyColorPrimary: string;

  @Expose()
  @ApiProperty()
  jerseyColorSecondary: string;

  @Expose()
  @ApiProperty()
  jerseyColorTertiary: string;

  @Expose()
  @ApiProperty({ type: TeamSummaryLeagueDto, nullable: true })
  @Type(() => TeamSummaryLeagueDto)
  league: TeamSummaryLeagueDto | null;

  @Expose()
  @ApiProperty({ type: TeamSummaryManagerDto, nullable: true })
  @Type(() => TeamSummaryManagerDto)
  manager: TeamSummaryManagerDto | null;

  @Expose()
  @ApiProperty({ type: TeamSummaryStadiumDto, nullable: true })
  @Type(() => TeamSummaryStadiumDto)
  stadium: TeamSummaryStadiumDto | null;

  @Expose()
  @ApiProperty({ type: TeamSummaryFansDto, nullable: true })
  @Type(() => TeamSummaryFansDto)
  fans: TeamSummaryFansDto | null;

  /** Floored team morale tier (0–10). Publicly visible; fractional part stays hidden. */
  @Expose()
  @ApiProperty()
  moraleLevel: number;

  /** Rounded dynamic team power rating. */
  @Expose()
  @ApiProperty()
  powerRating: number;

  @Expose()
  @ApiProperty({ type: TeamSummaryStandingDto, nullable: true })
  @Type(() => TeamSummaryStandingDto)
  standing: TeamSummaryStandingDto | null;

  @Expose()
  @ApiProperty({ type: [TeamSummaryMatchDto] })
  @Type(() => TeamSummaryMatchDto)
  recentMatches: TeamSummaryMatchDto[];

  @Expose()
  @ApiProperty({ type: [TeamSummaryTrophyDto] })
  @Type(() => TeamSummaryTrophyDto)
  trophies: TeamSummaryTrophyDto[];

  @Expose()
  @ApiProperty({ type: [TeamSummarySeasonHistoryDto] })
  @Type(() => TeamSummarySeasonHistoryDto)
  seasonHistory: TeamSummarySeasonHistoryDto[];
}

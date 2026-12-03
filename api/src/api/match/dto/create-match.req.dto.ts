import { MatchType } from '@goalxi/database';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  Min,
} from 'class-validator';

export class CreateMatchReqDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  leagueId!: number;

  @IsInt()
  @Min(1)
  season!: number;

  @IsInt()
  @Min(1)
  week!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  homeTeamId!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  awayTeamId!: number;

  @IsDateString()
  scheduledAt!: string;

  @IsEnum(MatchType)
  @IsOptional()
  type?: MatchType;
}

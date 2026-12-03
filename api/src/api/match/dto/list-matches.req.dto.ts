import { MatchStatus, MatchType } from '@goalxi/database';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class ListMatchesReqDto {
  @IsString()
  @IsOptional()
  leagueId?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  teamId?: number;

  @IsInt()
  @IsOptional()
  @Type(() => Number)
  season?: number;

  @IsInt()
  @IsOptional()
  @Type(() => Number)
  week?: number;

  @IsInt()
  @IsOptional()
  @Type(() => Number)
  round?: number;

  @IsEnum(MatchStatus)
  @IsOptional()
  status?: MatchStatus;

  @IsEnum(MatchType)
  @IsOptional()
  type?: MatchType;

  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @IsInt()
  @Min(1)
  @Max(500)
  @IsOptional()
  @Type(() => Number)
  limit?: number = 500;
}

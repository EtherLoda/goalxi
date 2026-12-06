import { MatchStatus, MatchType } from '@goalxi/database';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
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

  @IsBoolean()
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined ? undefined : value === true || value === 'true',
  )
  isYouth?: boolean;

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

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { VISIT_SUBJECT_TYPES, VisitSubjectType } from '../visit-subject.type';

const SUBJECT_ID_RE =
  /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export class RecordVisitReqDto {
  @ApiProperty({ enum: VISIT_SUBJECT_TYPES })
  @IsIn(VISIT_SUBJECT_TYPES)
  subjectType!: VisitSubjectType;

  @ApiProperty()
  @Transform(({ value }) =>
    value === undefined || value === null ? value : String(value),
  )
  @IsString()
  @Matches(SUBJECT_ID_RE)
  subjectId!: string;
}

export class ListVisitsReqDto {
  @ApiProperty({ enum: VISIT_SUBJECT_TYPES })
  @IsIn(VISIT_SUBJECT_TYPES)
  subjectType!: VisitSubjectType;

  @ApiProperty()
  @Transform(({ value }) =>
    value === undefined || value === null ? value : String(value),
  )
  @IsString()
  @Matches(SUBJECT_ID_RE)
  subjectId!: string;

  /**
   * How many visitors to return. The panel shows 8; the ceiling exists
   * because the query is a `ZREVRANGE` whose cost grows with `limit`.
   */
  @ApiPropertyOptional({ default: 8, minimum: 1, maximum: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

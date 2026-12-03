import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { AnnouncementType } from '@goalxi/database';

/** Languages the archive can serve. Anything else falls back to Chinese. */
export const ANNOUNCEMENT_LOCALES = ['zh', 'en'] as const;
export type AnnouncementLocale = (typeof ANNOUNCEMENT_LOCALES)[number];

export const ANNOUNCEMENT_TONES = ['primary', 'tertiary', 'error'] as const;

/** One locale's copy. `content` is Markdown, never HTML. */
export class AnnouncementTranslationDto {
  @IsString()
  @MaxLength(255)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  summary?: string;

  @IsString()
  content!: string;
}

export class ListAnnouncementsReqDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number = 10;

  @IsOptional()
  @IsEnum(AnnouncementType)
  type?: AnnouncementType;

  @IsOptional()
  @IsIn(ANNOUNCEMENT_LOCALES)
  locale?: AnnouncementLocale;
}

/**
 * Admin create/update body.
 *
 * `zh` is required and `en` optional on purpose: an announcement that
 * exists only in English would leave the Chinese archive with a hole,
 * while a missing English translation degrades to the Chinese text.
 */
export class UpsertAnnouncementReqDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  slug?: string;

  @IsEnum(AnnouncementType)
  type!: AnnouncementType;

  @IsOptional()
  @IsIn(ANNOUNCEMENT_TONES)
  tone?: (typeof ANNOUNCEMENT_TONES)[number];

  @IsOptional()
  @IsBoolean()
  isPinned?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  priority?: number;

  /** ISO timestamp; omit to publish immediately (when `isActive`). */
  @IsOptional()
  @IsString()
  publishedAt?: string;

  @IsOptional()
  @IsString()
  expiresAt?: string;

  @ValidateNested()
  @Type(() => AnnouncementTranslationDto)
  zh!: AnnouncementTranslationDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => AnnouncementTranslationDto)
  en?: AnnouncementTranslationDto;
}

export class AnnouncementIdParamDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id!: number;
}

export class AnnouncementSlugParamDto {
  @IsString()
  slug!: string;
}

/** Kept for callers that batch ids (unused by the UI today). */
export class MarkAnnouncementsReadReqDto {
  @IsOptional()
  @IsArray()
  @Type(() => Number)
  @IsInt({ each: true })
  ids?: number[];
}

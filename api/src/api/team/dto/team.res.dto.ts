import { BenchConfig } from '@goalxi/database';
import { Expose, Type } from 'class-transformer';

export class TeamResDto {
  @Expose()
  id: string;

  @Expose()
  userId: string;

  @Expose()
  leagueId: string | null;

  @Expose()
  name: string;

  @Expose()
  shortCode: string;

  @Expose()
  nationality?: string;

  @Expose()
  country: string;

  @Expose()
  province: string | null;

  @Expose()
  logoUrl: string;

  @Expose()
  jerseyColorPrimary: string;

  @Expose()
  jerseyColorSecondary: string;

  @Expose()
  jerseyColorTertiary: string;

  @Expose()
  foundedYear: number | null;

  @Expose()
  @Type(() => Date)
  managerSince: Date | null;

  @Expose()
  bio: string | null;

  @Expose()
  benchConfig: BenchConfig | null;

  @Expose()
  staminaTrainingIntensity: number;

  /** Floored team morale tier (0–10). Never exposes raw fractional morale. */
  @Expose()
  moraleLevel: number;

  /** Rounded dynamic team power rating (Best-11 roster power + recent performance). */
  @Expose()
  powerRating: number;

  @Expose()
  @Type(() => Date)
  trainingIntensityLastChangedAt: Date | null;

  @Expose()
  @Type(() => Date)
  createdAt: Date;

  @Expose()
  @Type(() => Date)
  updatedAt: Date;
}

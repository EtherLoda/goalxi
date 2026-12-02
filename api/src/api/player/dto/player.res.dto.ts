import {
  BooleanField,
  DateField,
  NumberField,
  StringField,
  StringFieldOptional,
  UUIDFieldOptional,
} from '@/decorators/field.decorators';
import { getFormTierLevel, getStaminaTierLevel } from '@goalxi/database';
import { Exclude, Expose, Transform } from 'class-transformer';

@Exclude()
export class PlayerPublicResDto {
  @NumberField({ int: true })
  @Expose()
  id: number;

  @UUIDFieldOptional()
  @Expose()
  teamId?: string | null;

  @UUIDFieldOptional()
  @Expose()
  motherClubId?: string | null;

  @BooleanField()
  @Expose()
  isMotherClub: boolean;

  /**
   * Club name resolved from the `team` relation. Only endpoints that join
   * the relation populate it (currently `GET /players/:id`); list endpoints
   * leave it null, so consumers must treat it as optional.
   */
  @StringFieldOptional()
  @Expose()
  teamName?: string | null;

  @StringField()
  @Expose()
  name: string;

  /** Romanized / Pinyin name for non-Latin players (e.g. "Zhang Weihao"). */
  @StringFieldOptional({ maxLength: 80 })
  @Expose()
  latinName?: string | null;

  @StringFieldOptional({ minLength: 2, maxLength: 2 })
  @Expose()
  nationality?: string;

  @StringField({ minLength: 2, maxLength: 2 })
  @Expose()
  country: string;

  @NumberField({ int: true })
  @Expose()
  createdDay: number;

  @BooleanField()
  @Expose()
  isYouth: boolean;

  @NumberField({ int: true })
  @Expose()
  age: number;

  @NumberField({ int: true })
  @Expose()
  ageDays: number;

  @BooleanField()
  @Expose()
  isGoalkeeper: boolean;

  @StringFieldOptional({ maxLength: 8 })
  @Expose()
  position?: string | null;

  /** 2026-11-24: manager-assigned shirt number (1-50), null if unassigned. */
  @Expose()
  shirtNumber?: number | null;

  @NumberField({ int: true })
  @Expose()
  overall: number;

  @NumberField({ int: true })
  @Expose()
  pwi: number;

  @StringField()
  @Expose()
  pwiDisplay: string;

  @BooleanField()
  @Expose()
  onTransfer: boolean;

  @StringFieldOptional()
  @Expose()
  specialty?: string | null;

  /**
   * v3 core specialty — primary path. The 60% of players who have no
   * specialty (4/12/24/60 distribution) get `coreSpecialty = null`
   * and `coreSpecialtyTier = 'SILVER'` (the tier is meaningless
   * without a code, but we always emit it so the FE can render the
   * tier badge unconditionally).
   */
  @StringFieldOptional()
  @Expose()
  coreSpecialty?: string | null;

  @StringFieldOptional()
  @Expose()
  coreSpecialtyTier?: 'DIAMOND' | 'GOLD' | 'SILVER';

  @NumberField({ int: true })
  @Expose()
  potentialAbility: number;

  /** 0-20 potential level on the skill scale; null while fogged. */
  @Expose()
  potentialLevel: number | null;

  @NumberField()
  @Expose()
  @Transform(({ value }) => Math.floor(value))
  experience: number;

  /** 1-8 condition tier mapped from engine form (1.0-5.99). */
  @NumberField()
  @Expose()
  @Transform(({ value }) => getFormTierLevel(value))
  form: number;

  /** 1-8 condition tier mapped from engine stamina (0.0-5.99). */
  @NumberField()
  @Expose()
  @Transform(({ value }) => getStaminaTierLevel(value))
  stamina: number;

  @NumberField({ int: true })
  @Expose()
  currentInjuryValue: number;

  @StringFieldOptional()
  @Expose()
  injuryType?: string | null;

  @StringFieldOptional()
  @Expose()
  injuryState?: 'minor' | 'severe' | null;

  @Expose()
  injuredAt?: Date | null;

  @Expose()
  estimatedRecoveryDays?: number;

  @NumberField({ int: true })
  @Expose()
  currentWage: number;

  @DateField()
  @Expose()
  createdAt: Date;

  @DateField()
  @Expose()
  updatedAt: Date;
}

@Exclude()
export class PlayerResDto extends PlayerPublicResDto {
  @Expose()
  @Transform(({ value }) => {
    if (!value) return value;
    const floored: any = {
      physical: {},
      technical: {},
      mental: {},
      setPieces: {},
    };

    for (const category of ['physical', 'technical', 'mental', 'setPieces']) {
      if (value[category]) {
        floored[category] = {};
        for (const attr in value[category]) {
          floored[category][attr] = Math.floor(value[category][attr]);
        }
      }
    }
    return floored;
  })
  currentSkills: any;

  @Expose()
  @Transform(({ value }) => {
    if (!value) return value;
    const floored: any = {
      physical: {},
      technical: {},
      mental: {},
      setPieces: {},
    };

    for (const category of ['physical', 'technical', 'mental', 'setPieces']) {
      if (value[category]) {
        floored[category] = {};
        for (const attr in value[category]) {
          floored[category][attr] = Math.floor(value[category][attr]);
        }
      }
    }
    return floored;
  })
  potentialSkills: any;
}

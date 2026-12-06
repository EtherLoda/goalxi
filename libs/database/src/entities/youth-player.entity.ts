import { AbstractEntity } from './abstract.entity';
import type { YouthFogState } from '../services/youth-fog';
import { TeamAcademyEntity } from './team-academy.entity';
import { Column, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { GAME_SETTINGS } from '../constants/game.constants';
import { currentGameDay } from '../utils/game-clock';
import type { PlayerSkills } from './player.entity';

/**
 * RFC 0002 addendum — a youth player lives in its own table.
 *
 * Deliberately absent: form, stamina, wage, contract, career stats, match
 * minutes, PWI inputs, nationality history, senior transfer fields. A youth
 * row is a prospect inside one academy, not a cheap senior player; the
 * promotion endpoint copies the columns that survive into a `player` row.
 *
 * `academy_id` is nullable only for intake candidates: the scout brings a
 * player in, the offer points at this row, and signing attaches it to the
 * academy. Declining deletes the row (offer cascades).
 */
@Entity('youth_player')
@Index(['academyId'])
export class YouthPlayerEntity extends AbstractEntity {
  constructor(data?: Partial<YouthPlayerEntity>) {
    super();
    Object.assign(this, data);
  }

  @PrimaryGeneratedColumn('increment', {
    type: 'int',
    primaryKeyConstraintName: 'PK_youth_player_id',
  })
  id!: number;

  @Column({ name: 'academy_id', type: 'int', nullable: true })
  academyId!: number | null;

  @ManyToOne(() => TeamAcademyEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'academy_id' })
  academy?: TeamAcademyEntity | null;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  /**
   * Romanized / Pinyin name for non-Latin scripts (e.g. "Zhang Weihao").
   * Carried over to `player.latin_name` upon senior promotion.
   */
  @Column({ name: 'latin_name', type: 'varchar', length: 80, nullable: true })
  latinName?: string | null;

  @Column({ type: 'varchar', length: 2, nullable: true })
  nationality?: string | null;

  /** ISO 3166-1 alpha-2 country code. Currently China-only (`CN`); multi-country ready. */
  @Column({ name: 'country', type: 'varchar', length: 2, nullable: false, default: 'CN' })
  country!: string;

  @Column({ type: 'varchar', length: 8, nullable: true })
  position?: string | null;

  @Column({ name: 'is_goalkeeper', type: 'boolean', default: false })
  isGoalkeeper!: boolean;

  @Column({ name: 'current_skills', type: 'jsonb' })
  currentSkills!: PlayerSkills;

  @Column({ name: 'potential_skills', type: 'jsonb' })
  potentialSkills!: PlayerSkills;

  @Column({ name: 'potential_ability', type: 'int', default: 50 })
  potentialAbility!: number;

  @Column({ name: 'core_specialty', type: 'varchar', length: 32, nullable: true })
  coreSpecialty?: string | null;

  @Column({ name: 'core_specialty_tier', type: 'varchar', length: 8, nullable: true })
  coreSpecialtyTier?: string | null;

  @Column({ name: 'youth_fog', type: 'jsonb', default: () => "'{}'::jsonb" })
  youthFog!: YouthFogState;

  @Column({ name: 'potential_revealed', type: 'boolean', default: false })
  potentialRevealed!: boolean;

  /**
   * Whether the scout spotted his innate specialty. A call only surfaces it
   * half the time; signing (and the founding squad) always reveals it.
   */
  @Column({ name: 'specialty_revealed', type: 'boolean', default: false })
  specialtyRevealed!: boolean;

  /**
   * Youth injury (blueprint 4.6, 2026-11-23). Weeks left out; 0 = fit.
   * An injured youth is left out of the weekly XI, so he plays 0 minutes
   * and earns 0 TP while out. Decremented once per weekly tick.
   */
  @Column({ name: 'injury_weeks', type: 'int', default: 0 })
  injuryWeeks!: number;

  /** 'minor' | 'severe' while injured, null when fit. */
  @Column({ name: 'injury_state', type: 'varchar', length: 16, nullable: true })
  injuryState!: 'minor' | 'severe' | null;

  /** Same vocabulary as the senior injury types (muscle, ligament, ...). */
  @Column({ name: 'injury_type', type: 'varchar', length: 16, nullable: true })
  injuryType!: string | null;

  @Column({ name: 'created_day', type: 'int', default: 0 })
  createdDay!: number;

  /**
   * Cumulative match experience (XP). Youth candidates enter between L1–L2
   * (10..34 XP), earn 0.1 XP per full 90-minute youth match, and carry this
   * total into the senior squad upon promotion.
   */
  @Column({ type: 'double precision', default: 0 })
  experience!: number;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt?: Date;

  get daysAlive(): number {
    return currentGameDay() - this.createdDay;
  }

  get age(): number {
    return Math.floor(this.daysAlive / GAME_SETTINGS.DAYS_PER_YEAR);
  }
}

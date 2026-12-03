import {
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { AbstractEntity } from './abstract.entity';

/**
 * A snapshot of a team's skill-training roster, taken two hours before
 * the weekly training tick.
 *
 * The orchestrator worker reads this row instead of the live
 * `coach_player_assignment` table, so a manager who changes assignments
 * between the lock and the tick cannot alter that week's training.
 *
 * One row per `(teamId, season, week)`.
 */
@Entity('training_roster_lock')
@Unique('UQ_training_roster_lock_team_season_week', [
  'teamId',
  'season',
  'week',
])
@Index('IDX_training_roster_lock_team_id', ['teamId'])
export class TrainingRosterLockEntity extends AbstractEntity {
  @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_training_roster_lock_id' })
  id: number;

  @Column({ name: 'team_id', type: 'int' })
  teamId: number;

  @Column({ type: 'int' })
  season: number;

  @Column({ type: 'int' })
  week: number;

  @Column({ name: 'locked_at', type: 'timestamptz' })
  lockedAt: Date;

  /** Global stamina/skill trade-off captured at lock time. */
  @Column({ name: 'stamina_intensity', type: 'float' })
  staminaIntensity: number;

  /** Fitness-coach multiplier captured at lock time. */
  @Column({ name: 'fitness_coach_bonus', type: 'float' })
  fitnessCoachBonus: number;

  /**
   * Frozen coach assignments. Coach level/skill/category are snapshotted
   * because firing a coach after the lock must not change that week.
   */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  entries: TrainingRosterLockEntry[];
}

export interface TrainingRosterLockEntry {
  playerId: number;
  coachId: number;
  coachName: string;
  coachLevel: number;
  trainingCategory: string;
  trainedSkill: string | null;
}

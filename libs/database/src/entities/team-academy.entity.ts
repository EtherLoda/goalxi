import { Entity, Column, PrimaryGeneratedColumn, Index, ManyToOne, JoinColumn } from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { TeamEntity } from './team.entity';
import { StaffEntity } from './staff.entity';

/**
 * RFC 0002 — Youth Academy. One row per manager-owned club (D2: BOT clubs
 * never get an academy row). This is the academy's identity + upgrade
 * state; per-week activity lives in `youth_training_log`, and the roster
 * itself is just `player` rows with `is_youth = true` and
 * `team_id` set to the parent club.
 *
 * There is deliberately NO `youth_team` link here. The old
 * `youth_team` / `youth_league` pyramid is not re-activated: an academy
 * is a property of the senior club, not a separate team in a separate
 * league.
 */
@Entity('team_academy')
@Index(['teamId'], { unique: true })
export class TeamAcademyEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_team_academy_id' })
    id!: string;

    /** Parent senior club. Unique — an academy has no independent identity. */
    @Column({ name: 'team_id', type: 'uuid' })
    teamId!: string;

    @ManyToOne(() => TeamEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    /** Academy rating 1-5 (displayed as stars). Opens capacity 16/18/20. */
    @Column({ type: 'int', default: 1 })
    rating!: number;

    /** Roster cap. Derived from `rating` when the academy is created. */
    @Column({ type: 'int', default: 16 })
    capacity!: number;

    /** Facility level 1-5. Multiplies weekly training points (0.95-1.15). */
    @Column({ name: 'facility_level', type: 'int', default: 1 })
    facilityLevel!: number;

    /**
     * The single youth coach (D5/D13: exactly one). FK to `staff`; the
     * staff row's role must be `YOUTH_COACH`. Nullable so a club can run
     * the academy without a coach (weaker multiplier, no coach effect).
     */
    @Column({ name: 'coach_staff_id', type: 'uuid', nullable: true })
    coachStaffId!: string | null;

    @ManyToOne(() => StaffEntity, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'coach_staff_id' })
    coach?: StaffEntity | null;

    /** Game week (absolute, never reset) the academy was founded in. */
    @Column({ name: 'founded_week', type: 'int' })
    foundedWeek!: number;

    /**
     * "Intake bumper year" flag: 5% of academies get it per season. Storage
     * only in M0 — the intake roll that reads it lands in M3.
     */
    @Column({ name: 'season_intake_bonus', type: 'int', default: 0 })
    seasonIntakeBonus!: number;

    /**
     * D14: the three players who train this week. Player ids (integer,
     * matching player.id). Re-picked every week; an id that no longer
     * belongs to the academy is treated as an empty slot by the tick.
     */
    @Column({ name: 'slot_player_ids', type: 'jsonb', default: () => "'[]'::jsonb" })
    slotPlayerIds!: number[];

    /** Game-week key (season * 100 + week) of the last generated intake. */
    @Column({ name: 'intake_week', type: 'int', default: 0 })
    intakeWeek!: number;

    /** Week key the extra-draw budget below belongs to. */
    @Column({ name: 'draw_week', type: 'int', default: 0 })
    drawWeek!: number;

    /** Extra scouting draws used this week (cap 3, see AcademyService). */
    @Column({ name: 'draws_this_week', type: 'int', default: 0 })
    drawsThisWeek!: number;

    /** Week key the observation budget below belongs to. */
    @Column({ name: 'obs_week', type: 'int', default: 0 })
    obsWeek!: number;

    /**
     * Attention points left this week (blueprint 6.1: 3 per academy).
     * Spent on a fitness test (1) or a video review (2); refilled when the
     * week key changes.
     */
    @Column({ name: 'obs_points', type: 'int', default: 3 })
    obsPoints!: number;
}

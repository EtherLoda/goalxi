import { Entity, Column, PrimaryGeneratedColumn, Index, ManyToOne, JoinColumn } from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { TeamEntity } from './team.entity';
import { StaffEntity } from './staff.entity';

/**
 * RFC 0002 — Youth Academy. One row per manager-owned club (D2: BOT clubs
 * never get an academy row). This is the academy's identity + upgrade
 * state; per-week activity lives in `youth_training_log`, and the roster
 * itself is `youth_player` rows pointing back at this academy.
 *
 * There is deliberately NO `youth_team` link here. The old
 * `youth_team` / `youth_league` pyramid is not re-activated: an academy
 * is a property of the senior club, not a separate team in a separate
 * league.
 */
@Entity('team_academy')
@Index(['teamId'], { unique: true })
export class TeamAcademyEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_team_academy_id' })
    id!: number;

    /** Parent senior club. Unique — an academy has no independent identity. */
    @Column({ name: 'team_id', type: 'int' })
    teamId!: number;

    @ManyToOne(() => TeamEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    /**
     * The academy's own name (e.g. "Northgate Academy"). Renamable — the
     * youth side is an entity the manager names, not just a hidden property
     * of the senior club. Null falls back to the senior club's name.
     */
    @Column({ type: 'varchar', length: 80, nullable: true })
    name!: string | null;

    /** Academy rating 1-5 (displayed as stars). Opens capacity 16/18/20. */
    @Column({ type: 'int', default: 1 })
    rating!: number;

    /** Roster cap. Derived from `rating` when the academy is created. */
    @Column({ type: 'int', default: 16 })
    capacity!: number;

    /**
     * The single youth coach (D5/D13: exactly one). FK to `staff`; the
     * staff row's role must be `YOUTH_COACH`. Nullable so a club can run
     * the academy without a coach (weaker multiplier, no coach effect).
     */
    @Column({ name: 'coach_staff_id', type: 'int', nullable: true })
    coachStaffId!: number | null;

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

    /**
     * Academy-wide weekly training category (`physical` | `attacking` |
     * `defending` | `goalkeeper`), independent of whether a youth coach is
     * hired. Defaults to `physical`.
     */
    @Column({ name: 'training_focus', type: 'varchar', length: 20, default: 'physical' })
    trainingFocus!: string;

    /**
     * The single academy scout (2026-11-18). FK to `staff`; the row's role
     * must be `YOUTH_SCOUT` and its level (1-3) is the weekly call budget.
     * Nullable: an academy with no scout cannot call at all.
     */
    @Column({ name: 'scout_staff_id', type: 'int', nullable: true })
    scoutStaffId!: number | null;

    @ManyToOne(() => StaffEntity, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'scout_staff_id' })
    scout?: StaffEntity | null;

    /**
     * The single academy analyst (D23, 2026-11-23). FK to `staff`; role
     * `YOUTH_ANALYST`, level 1-3. Weekly observation points = 1 + level.
     * Nullable: no analyst means the base 1 point a week.
     */
    @Column({ name: 'analyst_staff_id', type: 'int', nullable: true })
    analystStaffId!: number | null;

    @ManyToOne(() => StaffEntity, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'analyst_staff_id' })
    analyst?: StaffEntity | null;

    /** Week key the scout call counter below belongs to (lazy reset). */
    @Column({ name: 'scout_call_week', type: 'int', default: 0 })
    scoutCallWeek!: number;

    /** Scout calls used this week; the cap is the scout's level (1-3). */
    @Column({ name: 'scout_calls_used', type: 'int', default: 0 })
    scoutCallsUsed!: number;

    /**
     * Week key of the last signing. One recruit per week: when this equals
     * the current week key, calls and signings are both blocked.
     */
    @Column({ name: 'recruit_week', type: 'int', default: 0 })
    recruitWeek!: number;

    /**
     * Rating points (2026-11-23 rework), 0..600. Stars by threshold:
     * ★1 0, ★2 50, ★3 150, ★4 300, ★5 500. Moved every weekly tick (decay,
     * wins, graduate senior apps) and on each promotion; never negative.
     */
    @Column({ name: 'rating_points', type: 'int', default: 0 })
    ratingPoints!: number;

    /**
     * Graduate senior appearances since the last weekly tick. The tick
     * credits min(5, this) points and resets it to 0.
     */
    @Column({ name: 'week_senior_apps', type: 'int', default: 0 })
    weekSeniorApps!: number;

    /** Season counters for display (overview "this season"), reset at season start. */
    @Column({ name: 'season_promotions', type: 'int', default: 0 })
    seasonPromotions!: number;

    @Column({ name: 'season_starter_apps', type: 'int', default: 0 })
    seasonStarterApps!: number;

    @Column({ name: 'season_youth_wins', type: 'int', default: 0 })
    seasonYouthWins!: number;

    /** Season whose rollover already consumed the counters above. */
    @Column({ name: 'last_rolled_season', type: 'int', default: 0 })
    lastRolledSeason!: number;

    /** Week key the observation budget below belongs to. */
    @Column({ name: 'obs_week', type: 'int', default: 0 })
    obsWeek!: number;

    /**
     * Attention points left this week. Spent on a fitness test (1) or a
     * video review (2); refilled to `obsMax` when the week key changes.
     */
    @Column({ name: 'obs_points', type: 'int', default: 3 })
    obsPoints!: number;

    /**
     * This week's observation cap, frozen at the week's first read:
     * 1 + analyst level (D23). Stored so a mid-week hire or fire neither
     * tops up nor claws back the current week.
     */
    @Column({ name: 'obs_max', type: 'int', default: 1 })
    obsMax!: number;
}

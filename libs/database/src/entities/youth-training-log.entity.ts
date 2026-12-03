import { Entity, Column, PrimaryGeneratedColumn, Index, ManyToOne, JoinColumn } from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { YouthPlayerEntity } from './youth-player.entity';
import { TeamEntity } from './team.entity';
import type { YouthFogReveal } from '../services/youth-fog';

/**
 * Persisted `computeYouthTp` breakdown. Written verbatim to
 * `youth_training_log.breakdown` so "why did he not grow" is answerable
 * after the fact without re-deriving the week's inputs.
 */
export interface YouthTpBreakdown {
    /** BASE_WEEKLY_TRAINING (30) before any multiplier. */
    base: number;
    /** Youth age curve multiplier (0.70-0.92). */
    ageFactor: number;
    /** Academy rating x personality x coach (0.81-1.48). */
    quality: number;
    /** Match exposure multiplier: min(1, minutes / 90). */
    exposure: number;
    /** Hard ceiling: 0.95 x the same-age senior weekly TP. */
    cap: number;
    /** How much of the raw total the cap removed (0 when uncapped). */
    cappedBy?: number;
    /** True when `cappedBy` was non-zero; kept so the UI can badge the row. */
    capped?: boolean;

    // ---- audit extras (optional): the individual multipliers that
    // produced `quality`, plus the skill delta. They are stored so a
    // support question ("why did my ★5 academy only give 12 points?")
    // can be answered from one row without replaying the week.
    academy?: number;
    /** @deprecated facility multiplier; only rows written before 2026-11-18. */
    facility?: number;
    personality?: number;
    coach?: number;
    skillFrom?: number;
    skillTo?: number;
    spent?: number;
    /** Fog skill keys revealed this week (M3 report input). */
    revealed?: string[];
    /** Per-side fog reveals (`current` vs `potential`) recorded this week. */
    revealedDetails?: YouthFogReveal[];
    /** Set instead of the multipliers when the player sat outside a slot. */
    reason?: string;
}

/**
 * RFC 0002 — one row per youth player per week. The log is the audit
 * trail AND the source of truth for "did this player train this week":
 *
 * - `slotIndex === null` means the player was NOT in one of the three
 *   training slots (D13) and therefore earned 0 TP. A row still exists so
 *   the UI can show "waiting" instead of "no data".
 * - `skillKey` is the single skill rolled from the position weight table
 *   (D14), not all ten skills. One slot trains one skill per week.
 *
 * Never write this from a request handler: only the weekly youth tick may
 * insert/update rows here, because `tpGranted` must match the settings of
 * the week it is stamped with.
 */
@Entity('youth_training_log')
@Index(['playerId', 'season', 'week'])
export class YouthTrainingLogEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'bigint', primaryKeyConstraintName: 'PK_youth_training_log_id' })
    id!: string;

    // `player.id` is an incrementing INTEGER, not a uuid (see
    // PlayerEntity's `@PrimaryGeneratedColumn('increment', { type: 'int' })`).
    // Typing this as uuid makes Postgres reject the foreign key.
    @Column({ name: 'player_id', type: 'int' })
    playerId!: number;

    @ManyToOne(() => YouthPlayerEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'player_id' })
    player?: YouthPlayerEntity;

    @Column({ name: 'team_id', type: 'int' })
    teamId!: number;

    @ManyToOne(() => TeamEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'team_id' })
    team?: TeamEntity;

    @Column({ type: 'int' })
    season!: number;

    @Column({ type: 'int' })
    week!: number;

    /**
     * 0..YOUTH_SLOT_COUNT-1, or null when the player sat outside the
     * slots. Null is meaningful (0 TP), not missing data.
     */
    @Column({ name: 'slot_index', type: 'int', nullable: true })
    slotIndex!: number | null;

    /** Skill rolled for this week's slot. Null when there was no slot. */
    @Column({ name: 'skill_key', type: 'varchar', length: 32, nullable: true })
    skillKey!: string | null;

    /** Minutes played in the week's youth match (0 when none). */
    @Column({ name: 'exposure_minutes', type: 'int', default: 0 })
    exposureMinutes!: number;

    /** Points actually awarded (already capped + rounded). */
    @Column({ name: 'tp_granted', type: 'float', default: 0 })
    tpGranted!: number;

    @Column({ type: 'jsonb', nullable: true })
    breakdown!: YouthTpBreakdown | null;
}

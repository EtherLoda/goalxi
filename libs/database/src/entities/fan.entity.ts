import { AbstractEntity } from './abstract.entity';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Fan Entity
 *
 * 球迷属性：
 * - totalFans: 球迷总数
 * - fanEmotion: 球迷情绪 (0-100)，每20分一档，共5档
 * - recentForm: 最近5场结果 (如 "WWDLL")
 */

/**
 * Per-tier hidden cap on `FanEntity.totalFans`. The fan cap grows with
 * league tier (mirroring the ticket multiplier — bigger clubs can
 * plausibly support more supporters). Keys 1–4 are the four active
 * league tiers; any tier > 4 falls through to the `FAN_CAP_BASE`
 * default of 100k in `getFanCap` below, so we don't bother encoding
 * `5: 100_000` here.
 */
export const FAN_HIDDEN_CAP = {
    1: 220_000,   // L1
    2: 180_000,   // L2
    3: 150_000,   // L3
    4: 120_000,   // L4
} as const;

/** 球迷情绪档次名称 */
export const FAN_EMOTION_TIER_NAMES = {
    0: { en: 'Hollow', zh: '沉寂' },
    1: { en: 'Simmering', zh: '冷却' },
    2: { en: 'Uncertain', zh: '观望' },
    3: { en: 'Building', zh: '升温' },
    4: { en: 'On Fire', zh: '狂热' },
} as const;

/** 联赛票价系数（收窄至 1.0–1.4×，防止 L1 门票收入过度压倒低级别） */
export const TICKET_PRICE_MULTIPLIER = {
    1: 1.4,   // L1
    2: 1.25,  // L2
    3: 1.12,  // L3
    4: 1.0,   // L4
} as const;

/** 获取票价系数（超过L4的都返回1.0） */
export function getTicketMultiplier(tier: number): number {
    return TICKET_PRICE_MULTIPLIER[tier as keyof typeof TICKET_PRICE_MULTIPLIER] ?? 1.0;
}

/** 球迷天花板基准值 */
export const FAN_CAP_BASE = 100_000;

/**
 * Get the per-tier fan cap. Tiers 1–4 use the explicit
 * `FAN_HIDDEN_CAP` table; anything higher falls through to
 * `FAN_CAP_BASE` (100k) so a future L5+ tier doesn't have to ship
 * a constants update before it works.
 */
export function getFanCap(tier: number): number {
    return FAN_HIDDEN_CAP[tier as keyof typeof FAN_HIDDEN_CAP] ?? FAN_CAP_BASE;
}

@Entity('fan')
export class FanEntity extends AbstractEntity {
    @PrimaryGeneratedColumn('increment', { type: 'int', primaryKeyConstraintName: 'PK_fan_id' })
    id!: number;

    @Column({ name: 'team_id', type: 'int' })
    teamId!: number;

    /** 球迷总数 */
    @Column({ name: 'total_fans', type: 'int', default: 10000 })
    totalFans!: number;

    /** 上一次球迷结算的净增减（每周三、周六 12:00 UTC 各结算一次，如 +230 / -150） */
    @Column({ name: 'last_weekly_change', type: 'int', default: 0 })
    lastWeeklyChange!: number;

    /** 球迷情绪 (0-100) */
    @Column({ name: 'fan_emotion', type: 'int', default: 50 })
    fanEmotion!: number;

    /** 最近5场结果 */
    @Column({ name: 'recent_form', type: 'varchar', length: 10, default: '' })
    recentForm!: string;

    /** 赛季期待档位 (1-7)：1=重建起步 … 7=志在夺冠 */
    @Column({ name: 'season_expectation', type: 'int', default: 1 })
    seasonExpectation!: number;

    /** 在当前联赛级别连续驻留的赛季数 (1+) */
    @Column({ name: 'seasons_in_tier', type: 'int', default: 1 })
    seasonsInTier!: number;

    constructor(data?: Partial<FanEntity>) {
        super();
        Object.assign(this, data);
    }
}

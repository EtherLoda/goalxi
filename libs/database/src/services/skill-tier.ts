/**
 * Skill / Experience / Condition Tier Labels
 * ------------------------------------------
 * 21 discrete labels (level 0 → 20) describing a player’s level.
 * Reusable across:
 *   1. Skills & Potential — the 0-20 attribute scale (pace, finishing, etc.)
 *   2. Experience — the cumulative level from matches (also 0-20)
 *   3. Lane strength — match ratings (0-20)
 *   4. Form & Stamina — weekly condition bands mapped onto levels 1-8
 *
 * Pure data + tiny lookups. No DB / i18n coupling — labels are inlined
 * here so the spec can lock the full 21-level grid in one place.
 */

export type SkillTierLevel =
    | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
    | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20;

export type ConditionTierLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const CONDITION_TIER_MIN: ConditionTierLevel = 1;
export const CONDITION_TIER_MAX: ConditionTierLevel = 8;

export type SkillTierLocale = 'zh' | 'en';

export interface SkillTier {
    readonly level: SkillTierLevel;
    readonly zh: string;
    readonly en: string;
}


/**
 * 21-tier strength label, indexed by level (0-20).
 * The array is the source of truth: index = level.
 *
 * Levels 1-8 use universal quality adjectives shared by skills, experience,
 * potential, lane ratings, form, and stamina:
 *
 *   L0  = None              (无)
 *   L1  = Terrible          (糟糕)
 *   L2  = Poor              (差劲)
 *   L3  = Weak              (欠佳)
 *   L4  = Average           (一般)
 *   L5  = Passable          (合格)
 *   L6  = Good              (良好)
 *   L7  = Solid             (稳健)
 *   L8  = Excellent         (优秀)
 *   L9  = Formidable        (强大)
 *   L10 = Outstanding       (杰出)
 *   L11 = Superb            (精湛)
 *   L12 = Apex              (顶尖)
 *   L13 = Superior          (卓越)
 *   L14 = World-Class       (超一流)
 *   L15 = Magnificent       (卓绝)
 *   L16 = Exceptional       (出类拔萃)
 *   L17 = Peerless          (举世无双)
 *   L18 = Unmatched         (登峰造极)
 *   L19 = Transcendent      (空前绝后)
 *   L20 = Beyond Compare    (化境)
 */
export const SKILL_TIERS: readonly SkillTier[] = [
    { level: 0,  zh: '无',       en: 'None' },
    { level: 1,  zh: '糟糕',     en: 'Terrible' },
    { level: 2,  zh: '差劲',     en: 'Poor' },
    { level: 3,  zh: '欠佳',     en: 'Weak' },
    { level: 4,  zh: '一般',     en: 'Average' },
    { level: 5,  zh: '合格',     en: 'Passable' },
    { level: 6,  zh: '良好',     en: 'Good' },
    { level: 7,  zh: '稳健',     en: 'Solid' },
    { level: 8,  zh: '优秀',     en: 'Excellent' },
    { level: 9,  zh: '强大',     en: 'Formidable' },
    { level: 10, zh: '杰出',     en: 'Outstanding' },
    { level: 11, zh: '精湛',     en: 'Superb' },
    { level: 12, zh: '顶尖',     en: 'Apex' },
    { level: 13, zh: '卓越',     en: 'Superior' },
    { level: 14, zh: '超一流',   en: 'World-Class' },
    { level: 15, zh: '卓绝',     en: 'Magnificent' },
    { level: 16, zh: '出类拔萃', en: 'Exceptional' },
    { level: 17, zh: '举世无双', en: 'Peerless' },
    { level: 18, zh: '登峰造极', en: 'Unmatched' },
    { level: 19, zh: '空前绝后', en: 'Transcendent' },
    { level: 20, zh: '化境',     en: 'Beyond Compare' },
];

export function getSkillTierLabel(level: number, locale: SkillTierLocale = 'en'): string {
    if (!Number.isFinite(level)) return SKILL_TIERS[0][locale];
    const clamped = Math.max(0, Math.min(20, Math.floor(level)));
    return SKILL_TIERS[clamped][locale];
}

/**
 * Map raw engine `form` (`1.0 .. 5.99`) into the 8-tier display scale (`1 .. 8`)
 * backed by `SKILL_TIERS[1..8]`.
 *
 * The underlying engine formula and DB column stay on `1.0 .. 5.99`; this
 * projection gives managers 8 clear bands instead of 5 while keeping exact
 * sub-band decimals hidden.
 *
 *   1 (糟糕 / Terrible)  : < 1.60
 *   2 (差劲 / Poor)      : 1.60 .. 2.24
 *   3 (欠佳 / Weak)      : 2.25 .. 2.89
 *   4 (一般 / Average)   : 2.90 .. 3.49  (default 3.0 lands here)
 *   5 (合格 / Passable)  : 3.50 .. 4.09
 *   6 (良好 / Good)      : 4.10 .. 4.64
 *   7 (稳健 / Solid)     : 4.65 .. 5.19
 *   8 (优秀 / Excellent) : >= 5.20
 */
export function getFormTierLevel(form: number): ConditionTierLevel {
    if (!Number.isFinite(form)) return 4;
    if (form >= 5.2) return 8;
    if (form >= 4.65) return 7;
    if (form >= 4.1) return 6;
    if (form >= 3.5) return 5;
    if (form >= 2.9) return 4;
    if (form >= 2.25) return 3;
    if (form >= 1.6) return 2;
    return 1;
}

/**
 * Map raw engine `stamina` (`0.0 .. 5.99`) into the 8-tier display scale (`1 .. 8`)
 * backed by `SKILL_TIERS[1..8]`.
 *
 *   1 (糟糕 / Terrible)  : < 1.25
 *   2 (差劲 / Poor)      : 1.25 .. 1.99
 *   3 (欠佳 / Weak)      : 2.00 .. 2.69
 *   4 (一般 / Average)   : 2.70 .. 3.34  (default 3.0 lands here)
 *   5 (合格 / Passable)  : 3.35 .. 3.99
 *   6 (良好 / Good)      : 4.00 .. 4.64
 *   7 (稳健 / Solid)     : 4.65 .. 5.24
 *   8 (优秀 / Excellent) : >= 5.25
 */
export function getStaminaTierLevel(stamina: number): ConditionTierLevel {
    if (!Number.isFinite(stamina)) return 4;
    if (stamina >= 5.25) return 8;
    if (stamina >= 4.65) return 7;
    if (stamina >= 4.0) return 6;
    if (stamina >= 3.35) return 5;
    if (stamina >= 2.7) return 4;
    if (stamina >= 2.0) return 3;
    if (stamina >= 1.25) return 2;
    return 1;
}

/**
 * Morale Calculator — Pure team morale, match attitude & home advantage math.
 *
 * No DB or NestJS dependencies; shared by `api`, `engine`, and `orchestrator`.
 *
 * Design v2 rules:
 * - Morale & match attitude ONLY scale team attack and possession (6 lane cells).
 *   Defense, GK save rating, stamina decay, and foul rate are completely unaffected.
 * - Baseline is 5.50 (centre of tier 5 "Calm"): linear ±6% per level above/below 5.50.
 * - Match attitude applies an extra attack/possession multiplier:
 *     - RELAXED: -15% in-match, post-match morale ×1.20 (pure percentage, capped at 10.99)
 *     - NORMAL:   0%  in-match, no attitude morale change
 *     - ALL_OUT: +15% in-match, post-match morale ×0.60 (pure percentage, clamped at 0)
 * - Gentle expectation-based post-match result feedback tied to fan expectation (`expectedScore`).
 * - 4x weekly mean reversion toward equilibrium with distance-dependent rate:
 *   up to 12% at extreme distance (d=5.0), gentler in mid-range (~7% at d=2.5),
 *   and very slow near equilibrium (~2–3%).
 * - `PSYCHOLOGY_EXPERT` (Lv 1–5) raises the equilibrium target by +0.2 per level
 *   (from 5.50 at Lv 0 up to 6.50 at Lv 5).
 */

export enum MatchAttitude {
    RELAXED = 'relaxed',
    NORMAL = 'normal',
    ALL_OUT = 'all_out',
}

export const MATCH_ATTITUDES: readonly MatchAttitude[] = [
    MatchAttitude.RELAXED,
    MatchAttitude.NORMAL,
    MatchAttitude.ALL_OUT,
];

export function isMatchAttitude(value: unknown): value is MatchAttitude {
    return (
        typeof value === 'string' &&
        (MATCH_ATTITUDES as readonly string[]).includes(value)
    );
}

export const MORALE_MIN = 0.0;
export const MORALE_MAX = 10.99;
export const MORALE_NEUTRAL = 5.5;
export const EFFECTIVE_MORALE_MAX = 13.6;

export type MoraleTierLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
export type MoraleTierLocale = 'zh' | 'en';

export interface MoraleTier {
    readonly level: MoraleTierLevel;
    readonly zh: string;
    readonly en: string;
}

export const MORALE_TIERS: readonly MoraleTier[] = [
    { level: 0, zh: '崩溃', en: 'Shattered' },
    { level: 1, zh: '涣散', en: 'Broken' },
    { level: 2, zh: '低迷', en: 'Low' },
    { level: 3, zh: '沮丧', en: 'Downcast' },
    { level: 4, zh: '偏低', en: 'Uneasy' },
    { level: 5, zh: '平静', en: 'Calm' },
    { level: 6, zh: '振奋', en: 'Content' },
    { level: 7, zh: '高昂', en: 'High' },
    { level: 8, zh: '炽热', en: 'Fired Up' },
    { level: 9, zh: '狂热', en: 'Euphoric' },
    { level: 10, zh: '沸腾', en: 'Unstoppable' },
];

/**
 * Floor-based display level (0..10), matching skills/form/stamina convention.
 * Never expose raw fractional morale to clients.
 */
export function getMoraleDisplayLevel(morale: number): MoraleTierLevel {
    if (!Number.isFinite(morale)) return 5;
    const clamped = Math.max(MORALE_MIN, Math.min(MORALE_MAX, morale));
    return Math.floor(clamped) as MoraleTierLevel;
}

export function getMoraleTierLabel(
    morale: number,
    locale: MoraleTierLocale = 'en',
): string {
    return MORALE_TIERS[getMoraleDisplayLevel(morale)][locale];
}

/**
 * Engine-facing team-level morale & attitude modifiers.
 * All fields equal 1.0 when neutral (morale=5.5, attitude=normal, homeBonus=0).
 *
 * In v2, only `attackPossMult` varies; defense, GK, stamina, and fouls are decoupled.
 */
export interface MoraleModifiers {
    /** Multiplier on attack & possession lane strengths (6 cells: L/C/R × attack/possession). */
    readonly attackPossMult: number;
    /** Alias of `attackPossMult` kept for compatibility. */
    readonly laneMult: number;
    /** Always 1.0 in v2 (shot conversion & GK save are not multiplied by morale). */
    readonly conversionMult: number;
    /** Always 1.0 in v2 (stamina decay is decoupled from match attitude). */
    readonly fitnessDecay: number;
    /** Always 1.0 in v2 (foul rate is decoupled from match attitude). */
    readonly foulRate: number;
}

export const NEUTRAL_MORALE_MODIFIERS: Readonly<MoraleModifiers> = Object.freeze({
    attackPossMult: 1,
    laneMult: 1,
    conversionMult: 1,
    fitnessDecay: 1,
    foulRate: 1,
});

/**
 * Central tuning surface for Monte Carlo calibration (`debug-morale-calibration.spec.ts`).
 */
export const MORALE_ENGINE_TUNING = {
    /** Linear attack/possession percentage change per 1.0 morale level away from 5.50. */
    perLevelRate: 0.06,
    attitude: {
        [MatchAttitude.RELAXED]: {
            strengthMult: 0.85,
            fitnessDecay: 1.0,
            foulRate: 1.0,
        },
        [MatchAttitude.NORMAL]: {
            strengthMult: 1.0,
            fitnessDecay: 1.0,
            foulRate: 1.0,
        },
        [MatchAttitude.ALL_OUT]: {
            strengthMult: 1.15,
            fitnessDecay: 1.0,
            foulRate: 1.0,
        },
    },
} as const;

export const HOME_MORALE_CONSTANTS = {
    baseFamiliarity: 1.0,
    fanEmotionWeight: 0.85,
    attendanceWeight: 0.45,
    attendanceCap: 15_000,
} as const;

export const MORALE_DYNAMICS = {
    /** Pure post-match multiplier for RELAXED (+20%). */
    relaxedFactor: 1.2,
    /** Pure post-match multiplier for ALL_OUT (-40%). */
    allOutFactor: 0.6,
    /** Gentle expectation-driven match result feedback (tied to pre-match fan expectation). */
    resultSurpriseWeight: 0.4,
    blowoutMarginWeight: 0.1,
    blowoutGoalDiff: 3,
    winResultFloor: 0.03,
    lowProtectionThreshold: 2.5,
    lowProtectionFactor: 0.5,
    /**
     * Distance-dependent 4x-weekly reversion rate toward equilibrium (concave sqrt
     * curve so mid-range morale keeps drifting back instead of stalling):
     *   r(dist) = reversionMinRate + (reversionMaxRate - reversionMinRate) * sqrt(min(1, dist / reversionRefSpan))
     * Sampled rates (equilibrium = 5.50):
     *   m = 5.0 / 6.0 (d=0.5) →  8.8%
     *   m = 3.5 / 7.5 (d=2.0) → 11.7%
     *   m = 2.5 / 8.5 (d=3.0) → 13.0%
     *   m = 0.5 / 10.5 (d=5.0) → 15.0%
     */
    reversionMinRate: 0.06,
    reversionMaxRate: 0.15,
    reversionRefSpan: 5.0,
    reversionCurveExponent: 0.5,
    /** Psychology Expert lifts natural equilibrium by +0.2 per level (Lv 5: 5.5 -> 6.5). */
    psychologistEquilibriumBonusPerLevel: 0.2,
} as const;

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

/**
 * Temporary match-day effective morale bonus for the home team.
 * Never persisted to `team.morale`. Returns 0 on neutral venues.
 */
export function calculateHomeMoraleBonus(input: {
    isNeutralVenue: boolean;
    fanEmotion: number;
    attendance: number;
}): number {
    if (input.isNeutralVenue) return 0;

    const emotionRatio =
        clamp(Number.isFinite(input.fanEmotion) ? input.fanEmotion : 50, 0, 100) /
        100;
    const attendanceRatio = clamp(
        (Number.isFinite(input.attendance) ? input.attendance : 0) /
            HOME_MORALE_CONSTANTS.attendanceCap,
        0,
        1,
    );

    const bonus =
        HOME_MORALE_CONSTANTS.baseFamiliarity +
        HOME_MORALE_CONSTANTS.fanEmotionWeight * emotionRatio +
        HOME_MORALE_CONSTANTS.attendanceWeight * attendanceRatio;

    return Math.round(bonus * 1000) / 1000;
}

/**
 * Combine persisted team morale with temporary match-day home bonus.
 * Allowed to exceed `MORALE_MAX` (up to `EFFECTIVE_MORALE_MAX`) so a full-morale
 * home team still receives its home-atmosphere lift.
 */
export function calculateEffectiveMorale(
    morale: number,
    homeMoraleBonus: number = 0,
): number {
    const base = Number.isFinite(morale)
        ? clamp(morale, MORALE_MIN, MORALE_MAX)
        : MORALE_NEUTRAL;
    const bonus = Number.isFinite(homeMoraleBonus)
        ? Math.max(0, homeMoraleBonus)
        : 0;
    return clamp(base + bonus, MORALE_MIN, EFFECTIVE_MORALE_MAX);
}

/**
 * Resolve engine multipliers from effective morale and match attitude.
 * At (effectiveMorale = 5.5, attitude = NORMAL), all fields are strictly 1.
 */
export function resolveMoraleModifiers(
    effectiveMorale: number = MORALE_NEUTRAL,
    attitude: MatchAttitude = MatchAttitude.NORMAL,
    overrides?: {
        perLevelRate?: number;
    },
): MoraleModifiers {
    const safeMorale = Number.isFinite(effectiveMorale)
        ? clamp(effectiveMorale, MORALE_MIN, EFFECTIVE_MORALE_MAX)
        : MORALE_NEUTRAL;
    const safeAttitude = isMatchAttitude(attitude)
        ? attitude
        : MatchAttitude.NORMAL;

    const d = safeMorale - MORALE_NEUTRAL;
    if (d === 0 && safeAttitude === MatchAttitude.NORMAL) {
        return { ...NEUTRAL_MORALE_MODIFIERS };
    }

    const rate = overrides?.perLevelRate ?? MORALE_ENGINE_TUNING.perLevelRate;
    const baseMult = Math.max(0.5, 1 + d * rate);
    const att = MORALE_ENGINE_TUNING.attitude[safeAttitude];
    const attackPossMult = Math.round(baseMult * att.strengthMult * 10000) / 10000;

    return {
        attackPossMult,
        laneMult: attackPossMult,
        conversionMult: 1,
        fitnessDecay: 1,
        foulRate: 1,
    };
}

/**
 * Natural morale equilibrium for a club based on its active `PSYCHOLOGY_EXPERT`
 * level (0..5): 5.50 at Lv 0, +0.20 per level, up to 6.50 at Lv 5.
 */
export function calculateMoraleEquilibrium(psychologistLevel: number = 0): number {
    const level = clamp(
        Number.isFinite(psychologistLevel) ? Math.floor(psychologistLevel) : 0,
        0,
        5,
    );
    return (
        Math.round(
            (MORALE_NEUTRAL +
                level * MORALE_DYNAMICS.psychologistEquilibriumBonusPerLevel) *
                1000,
        ) / 1000
    );
}

/**
 * Distance-dependent base reversion rate toward `equilibrium`.
 * Faster near the extremes (up to 12% at d >= 5.0), gentler in mid-range
 * (~7% at d = 2.5), and very slow close to equilibrium.
 */
export function calculateMoraleReversionRate(
    morale: number,
    equilibrium: number = MORALE_NEUTRAL,
): number {
    const m = clamp(
        Number.isFinite(morale) ? morale : MORALE_NEUTRAL,
        MORALE_MIN,
        MORALE_MAX,
    );
    const target = clamp(
        Number.isFinite(equilibrium) ? equilibrium : MORALE_NEUTRAL,
        MORALE_MIN,
        MORALE_MAX,
    );
    const dist = Math.abs(m - target);
    if (dist < 1e-6) return 0;

    const ratio = Math.min(1, dist / MORALE_DYNAMICS.reversionRefSpan);
    const rate =
        MORALE_DYNAMICS.reversionMinRate +
        (MORALE_DYNAMICS.reversionMaxRate - MORALE_DYNAMICS.reversionMinRate) *
            Math.pow(ratio, MORALE_DYNAMICS.reversionCurveExponent);
    return Math.round(rate * 10000) / 10000;
}

export interface PostMatchMoraleInput {
    currentMorale: number;
    attitude: MatchAttitude;
    /** 1 = win, 0.5 = draw, 0 = loss */
    actualScore: 0 | 0.5 | 1;
    /** Expected score E in (0, 1) derived from TeamPowerRating (same basis as FanExpectation). */
    expectedScore: number;
    /** myGoals - oppGoals */
    goalDiff: number;
}

export interface PostMatchMoraleResult {
    moraleBefore: number;
    moraleAfter: number;
    attitudeDelta: number;
    resultDelta: number;
}

/**
 * Post-match morale settlement (v2):
 *   1. Apply pure percentage attitude change first:
 *      - RELAXED: ×1.20 (+20%, capped at 10.99, no artificial floor)
 *      - ALL_OUT: ×0.60 (-40%)
 *      - NORMAL:  unchanged
 *   2. Apply gentle expectation-based match result feedback tied to pre-match
 *      fan expectation (`expectedScore`).
 *   3. Clamp to [0.00, 10.99].
 */
export function calculatePostMatchMorale(
    input: PostMatchMoraleInput,
): PostMatchMoraleResult {
    const m0 = clamp(
        Number.isFinite(input.currentMorale) ? input.currentMorale : MORALE_NEUTRAL,
        MORALE_MIN,
        MORALE_MAX,
    );
    const attitude = isMatchAttitude(input.attitude)
        ? input.attitude
        : MatchAttitude.NORMAL;
    const expected = clamp(
        Number.isFinite(input.expectedScore) ? input.expectedScore : 0.5,
        0.01,
        0.99,
    );

    // Step 1: Pure percentage attitude delta
    let m1 = m0;
    if (attitude === MatchAttitude.RELAXED) {
        m1 = clamp(m0 * MORALE_DYNAMICS.relaxedFactor, MORALE_MIN, MORALE_MAX);
    } else if (attitude === MatchAttitude.ALL_OUT) {
        m1 = clamp(m0 * MORALE_DYNAMICS.allOutFactor, MORALE_MIN, MORALE_MAX);
    }
    const attitudeDelta = m1 - m0;

    // Step 2: Gentle fan-expectation-driven result delta
    const surprise = input.actualScore - expected;
    let margin = 0;
    if (input.goalDiff >= MORALE_DYNAMICS.blowoutGoalDiff) {
        margin = MORALE_DYNAMICS.blowoutMarginWeight * (1 - expected);
    } else if (input.goalDiff <= -MORALE_DYNAMICS.blowoutGoalDiff) {
        margin = -MORALE_DYNAMICS.blowoutMarginWeight * expected;
    }

    let rawResult = MORALE_DYNAMICS.resultSurpriseWeight * surprise + margin;
    if (input.actualScore === 1) {
        rawResult = Math.max(MORALE_DYNAMICS.winResultFloor, rawResult);
    } else if (input.actualScore === 0) {
        rawResult = Math.min(0, rawResult);
    }

    let finalResult = rawResult;
    if (rawResult < 0 && m1 < MORALE_DYNAMICS.lowProtectionThreshold) {
        finalResult = rawResult * MORALE_DYNAMICS.lowProtectionFactor;
    }

    const moraleAfter =
        Math.round(clamp(m1 + finalResult, MORALE_MIN, MORALE_MAX) * 1000) / 1000;

    return {
        moraleBefore: m0,
        moraleAfter,
        attitudeDelta: Math.round(attitudeDelta * 1000) / 1000,
        resultDelta: Math.round(finalResult * 1000) / 1000,
    };
}

/**
 * Periodic mean reversion toward the team's morale equilibrium (executed 4x
 * weekly by orchestrator), using a distance-dependent rate (up to 12% at
 * extremes, slower near equilibrium). Active `PSYCHOLOGY_EXPERT` (Lv 1–5)
 * shifts the equilibrium upward by +0.2 per level (5.5 -> 6.5 at Lv 5).
 */
export function calculateDailyMoraleReversion(
    currentMorale: number,
    psychologistLevel: number = 0,
): number {
    const m = clamp(
        Number.isFinite(currentMorale) ? currentMorale : MORALE_NEUTRAL,
        MORALE_MIN,
        MORALE_MAX,
    );
    const target = calculateMoraleEquilibrium(psychologistLevel);

    if (Math.abs(m - target) < 1e-6) {
        return target;
    }

    const rate = calculateMoraleReversionRate(m, target);
    const next = m + (target - m) * rate;
    return Math.round(clamp(next, MORALE_MIN, MORALE_MAX) * 1000) / 1000;
}

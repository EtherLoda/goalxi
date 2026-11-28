/**
 * Morale Calculator — Pure team morale, match attitude & home advantage math.
 *
 * No DB or NestJS dependencies; shared by `api`, `engine`, and `orchestrator`.
 * See `docs/design/morale-system.md` (v0.3) for the full design rationale.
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
 */
export interface MoraleModifiers {
    /** Multiplier on all 9 lane strengths (left/center/right × att/def/pos). */
    readonly laneMult: number;
    /** Symmetric multiplier on open-play shot rating and GK save rating. */
    readonly conversionMult: number;
    /** In-match stamina decay multiplier (attitude-driven). */
    readonly fitnessDecay: number;
    /** Foul weight multiplier (attitude-driven). */
    readonly foulRate: number;
}

export const NEUTRAL_MORALE_MODIFIERS: Readonly<MoraleModifiers> = Object.freeze({
    laneMult: 1,
    conversionMult: 1,
    fitnessDecay: 1,
    foulRate: 1,
});

/**
 * Central tuning surface for Monte Carlo calibration (`debug-morale-calibration.spec.ts`).
 */
export const MORALE_ENGINE_TUNING = {
    positiveSpan: 0.2,
    negativeSpan: 0.21,
    curveExponent: 0.9,
    conversionAlpha: 1.0,
    attitude: {
        [MatchAttitude.RELAXED]: {
            strengthMult: 0.88,
            fitnessDecay: 0.92,
            foulRate: 0.97,
        },
        [MatchAttitude.NORMAL]: {
            strengthMult: 1.0,
            fitnessDecay: 1.0,
            foulRate: 1.0,
        },
        [MatchAttitude.ALL_OUT]: {
            strengthMult: 1.12,
            fitnessDecay: 1.1,
            foulRate: 1.05,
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
    relaxedBaseGain: 1.6,
    allOutFactor: 0.5,
    allOutFloor: 0.5,
    upperDampingStart: 6.5,
    upperDampingSpan: 4.5,
    upperDampingMin: 0.35,
    lowProtectionThreshold: 2.5,
    lowProtectionFactor: 0.5,
    resultSurpriseWeight: 0.85,
    blowoutMarginWeight: 0.2,
    blowoutGoalDiff: 3,
    winResultFloor: 0.05,
    dailyBaseReversion: 0.12,
    psychologistHighDecayReductionPerLevel: 0.1,
    psychologistLowRecoveryBoostPerLevel: 0.12,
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

    const emotionRatio = clamp(
        Number.isFinite(input.fanEmotion) ? input.fanEmotion : 50,
        0,
        100,
    ) / 100;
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
    const base = Number.isFinite(morale) ? clamp(morale, MORALE_MIN, MORALE_MAX) : MORALE_NEUTRAL;
    const bonus = Number.isFinite(homeMoraleBonus) ? Math.max(0, homeMoraleBonus) : 0;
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
        positiveSpan?: number;
        negativeSpan?: number;
        conversionAlpha?: number;
    },
): MoraleModifiers {
    const safeMorale = Number.isFinite(effectiveMorale)
        ? clamp(effectiveMorale, MORALE_MIN, EFFECTIVE_MORALE_MAX)
        : MORALE_NEUTRAL;
    const safeAttitude = isMatchAttitude(attitude) ? attitude : MatchAttitude.NORMAL;

    const d = safeMorale - MORALE_NEUTRAL;
    const posSpan = overrides?.positiveSpan ?? MORALE_ENGINE_TUNING.positiveSpan;
    const negSpan = overrides?.negativeSpan ?? MORALE_ENGINE_TUNING.negativeSpan;
    const alpha = overrides?.conversionAlpha ?? MORALE_ENGINE_TUNING.conversionAlpha;

    let baseMult = 1;
    if (d > 0) {
        baseMult = 1 + posSpan * Math.pow(d / 5.0, MORALE_ENGINE_TUNING.curveExponent);
    } else if (d < 0) {
        baseMult = 1 - negSpan * Math.pow(Math.abs(d) / 5.0, MORALE_ENGINE_TUNING.curveExponent);
    }

    const att = MORALE_ENGINE_TUNING.attitude[safeAttitude];
    const laneMult = baseMult * att.strengthMult;
    const conversionMult = 1 + (laneMult - 1) * alpha;

    // Preserve exact 1.0 when both base and attitude are neutral.
    if (d === 0 && safeAttitude === MatchAttitude.NORMAL) {
        return { ...NEUTRAL_MORALE_MODIFIERS };
    }

    return {
        laneMult: Math.round(laneMult * 10000) / 10000,
        conversionMult: Math.round(conversionMult * 10000) / 10000,
        fitnessDecay: att.fitnessDecay,
        foulRate: att.foulRate,
    };
}

/**
 * Diminishing-returns damping for positive morale gains above 6.5.
 */
export function upperMoraleDamping(morale: number): number {
    if (morale <= MORALE_DYNAMICS.upperDampingStart) return 1.0;
    const ratio = (11.0 - morale) / MORALE_DYNAMICS.upperDampingSpan;
    return clamp(ratio, MORALE_DYNAMICS.upperDampingMin, 1.0);
}

export interface PostMatchMoraleInput {
    currentMorale: number;
    attitude: MatchAttitude;
    /** 1 = win, 0.5 = draw, 0 = loss */
    actualScore: 0 | 0.5 | 1;
    /** Expected score E in (0, 1) derived from TeamPowerRating. */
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
 * Post-match morale settlement:
 *   1. Apply active match-attitude change first (RELAXED gain / ALL_OUT halving).
 *   2. Apply expectation-based match-result feedback (with upper damping / low protection).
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

    // Step 1: Active attitude delta
    let m1 = m0;
    if (attitude === MatchAttitude.RELAXED) {
        m1 = m0 + MORALE_DYNAMICS.relaxedBaseGain * upperMoraleDamping(m0);
    } else if (attitude === MatchAttitude.ALL_OUT) {
        m1 = Math.max(MORALE_DYNAMICS.allOutFloor, m0 * MORALE_DYNAMICS.allOutFactor);
    }
    const attitudeDelta = m1 - m0;

    // Step 2: Passive surprise-driven result delta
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

    let dampedResult = rawResult;
    if (rawResult > 0) {
        dampedResult = rawResult * upperMoraleDamping(m1);
    } else if (rawResult < 0 && m1 < MORALE_DYNAMICS.lowProtectionThreshold) {
        dampedResult = rawResult * MORALE_DYNAMICS.lowProtectionFactor;
    }

    const moraleAfter =
        Math.round(clamp(m1 + dampedResult, MORALE_MIN, MORALE_MAX) * 1000) / 1000;

    return {
        moraleBefore: m0,
        moraleAfter,
        attitudeDelta: Math.round(attitudeDelta * 1000) / 1000,
        resultDelta: Math.round(dampedResult * 1000) / 1000,
    };
}

/**
 * Daily mean reversion toward 5.50, modulated by active PSYCHOLOGY_EXPERT level (0..5).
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
    const level = clamp(
        Number.isFinite(psychologistLevel) ? Math.floor(psychologistLevel) : 0,
        0,
        5,
    );

    if (Math.abs(m - MORALE_NEUTRAL) < 1e-6) {
        return MORALE_NEUTRAL;
    }

    const rate =
        m > MORALE_NEUTRAL
            ? MORALE_DYNAMICS.dailyBaseReversion *
              (1 - MORALE_DYNAMICS.psychologistHighDecayReductionPerLevel * level)
            : MORALE_DYNAMICS.dailyBaseReversion *
              (1 + MORALE_DYNAMICS.psychologistLowRecoveryBoostPerLevel * level);

    const next = m + (MORALE_NEUTRAL - m) * rate;
    return Math.round(clamp(next, MORALE_MIN, MORALE_MAX) * 1000) / 1000;
}

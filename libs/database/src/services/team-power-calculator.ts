/**
 * Team Power Rating & 7-Tier Fan Expectation Calculator.
 *
 * Pure functions (no DB / NestJS dependencies), shared by `api`, `engine`,
 * and `orchestrator`. See `docs/design/morale-system.md` (v0.3, §3–§4).
 *
 * Design summary:
 *   TeamPowerRating = RosterPower(Best-11 across 5 formations) + PerfDelta([-8, +8])
 *   - RosterPower intentionally excludes `potential` and `coreSpecialty` (D9).
 *   - Uses the exact same 0–100 skill scale as the match engine (`calculatePositionFit`
 *     for outfield, `gkRawRating / 2` for GK), multiplied by `expFactor` and a mild
 *     form factor.
 *   - Expected match score `E` feeds both post-match morale (§2.2) and the 7-tier
 *     fan expectation / `fanEmotion` update (§4).
 */

import { PlayerEntity, PlayerSkills } from '../entities/player.entity';
import { gkRawRating } from '../constants/gk-rating.constants';
import { FORMATIONS, FormationKey } from '../utils/auto-lineup.util';
import { calculatePositionFit } from '../utils/position-fit.util';
import { SimulationPlayerAttributes } from '../types/simulation-player';

/** Display/model multiplier on top of the 0–100 raw position-fit average (→ 0–1,000+ club power scale). */
export const POWER_SCALE_FACTOR = 10;
export const DEFAULT_ROSTER_POWER = 400;
export const PERF_DELTA_MIN = -80.0;
export const PERF_DELTA_MAX = 80.0;
export const PERF_DELTA_DECAY = 0.92;
export const PERF_DELTA_STEP = 20.0;

/** Logistic scale calibrated against GoalXI engine strength-gap win rates (×10 scale-invariant). */
export const POWER_EXPECTED_SCALE = 480;
/** Home-venue expected power shift (+30 home / -30 away, ~+3pp). */
export const HOME_EXPECTED_SHIFT = 30.0;

/** Lightweight player projection accepted by `calculateRosterPower`. */
export interface TeamPowerPlayerInput {
    id: number | string;
    isGoalkeeper: boolean;
    currentSkills: PlayerSkills;
    experience?: number;
    form?: number;
    injuryState?: 'severe' | 'minor' | null;
}

export enum FanExpectation {
    HEAVY_FAVORITES = 'heavy_favorites',
    CLEAR_FAVORITES = 'clear_favorites',
    SLIGHT_FAVORITES = 'slight_favorites',
    EVENLY_MATCHED = 'evenly_matched',
    SLIGHT_UNDERDOGS = 'slight_underdogs',
    CLEAR_UNDERDOGS = 'clear_underdogs',
    HEAVY_UNDERDOGS = 'heavy_underdogs',
}

export interface FanExpectationTier {
    readonly code: FanExpectation;
    readonly rank: -3 | -2 | -1 | 0 | 1 | 2 | 3;
    readonly zh: string;
    readonly en: string;
}

export const FAN_EXPECTATION_TIERS: readonly FanExpectationTier[] = [
    {
        code: FanExpectation.HEAVY_FAVORITES,
        rank: 3,
        zh: '碾压必胜',
        en: 'Heavy Favorites',
    },
    {
        code: FanExpectation.CLEAR_FAVORITES,
        rank: 2,
        zh: '志在必得',
        en: 'Clear Favorites',
    },
    {
        code: FanExpectation.SLIGHT_FAVORITES,
        rank: 1,
        zh: '略占上风',
        en: 'Slight Favorites',
    },
    {
        code: FanExpectation.EVENLY_MATCHED,
        rank: 0,
        zh: '势均力敌',
        en: 'Evenly Matched',
    },
    {
        code: FanExpectation.SLIGHT_UNDERDOGS,
        rank: -1,
        zh: '略处下风',
        en: 'Slight Underdogs',
    },
    {
        code: FanExpectation.CLEAR_UNDERDOGS,
        rank: -2,
        zh: '力争拿分',
        en: 'Clear Underdogs',
    },
    {
        code: FanExpectation.HEAVY_UNDERDOGS,
        rank: -3,
        zh: '期待奇迹',
        en: 'Heavy Underdogs',
    },
];

const FAN_EXPECTATION_BY_CODE: Readonly<Record<FanExpectation, FanExpectationTier>> =
    FAN_EXPECTATION_TIERS.reduce(
        (acc, tier) => {
            acc[tier.code] = tier;
            return acc;
        },
        {} as Record<FanExpectation, FanExpectationTier>,
    );

/** Mirror of `auto-lineup.util.ts` slot-to-fit mapping. */
const SLOT_TO_FIT_POSITION: Readonly<Record<string, string>> = {
    CBL: 'CB',
    CB: 'CB',
    CBR: 'CB',
    LWB: 'LWB',
    RWB: 'RWB',
    DMFL: 'DM',
    DMF: 'DM',
    DMFR: 'DM',
    CML: 'CM',
    CM: 'CM',
    CMR: 'CM',
    CAML: 'AM',
    CAM: 'AM',
    CAMR: 'AM',
    LM: 'LM',
    RM: 'RM',
    LW: 'LW',
    RW: 'RW',
    CFL: 'CFL',
    CF: 'CF',
    CFR: 'CFR',
};

const FORMATION_KEYS: readonly FormationKey[] = [
    '4-4-2',
    '4-3-3',
    '4-2-3-1',
    '3-5-2',
    '5-3-2',
];

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

/** Matches `ConditionSystem.expFactor` (base 3% + hyperbolic saturation 22%, k=100). */
function expFactor(exp: number | undefined): number {
    if (typeof exp !== 'number' || !Number.isFinite(exp)) return 1.03;
    const clamped = Math.max(0, exp);
    return 1 + 0.03 + (0.22 * clamped) / (clamped + 100);
}

/** Matches `ConditionSystem.statusCurve` (1..8+ -> 0.55..1.00; >= 8.0 is 100%). */
function formStatusCurve(form: number | undefined): number {
    const f =
        typeof form === 'number' && Number.isFinite(form)
            ? clamp(form, 1.0, 8.0)
            : 4.5;
    const span = 8.0 - 1.0;
    const pct =
        (1 - Math.exp(-0.25 * (f - 1.0))) / (1 - Math.exp(-0.25 * span));
    return 0.55 + 0.45 * pct;
}

/** Mild form weight (0.94..1.00) so random form dips do not misclassify top squads as minnows. */
function mildFormFactor(form: number | undefined): number {
    return 0.9 + 0.1 * formStatusCurve(form);
}

function toSimAttrs(player: TeamPowerPlayerInput): SimulationPlayerAttributes {
    const skills = (player.currentSkills ?? {}) as Record<string, any>;
    const num = (group: string, key: string): number => {
        const v = skills?.[group]?.[key];
        return typeof v === 'number' && Number.isFinite(v) ? v : 0;
    };

    return {
        pace: num('physical', 'pace'),
        strength: num('physical', 'strength'),
        positioning: num('mental', 'positioning'),
        composure: num('mental', 'composure'),
        freeKicks: num('setPieces', 'freeKicks'),
        penalties: num('setPieces', 'penalties'),
        finishing: num('technical', 'finishing'),
        passing: num('technical', 'passing'),
        dribbling: num('technical', 'dribbling'),
        defending: num('technical', 'defending'),
        gk_reflexes: player.isGoalkeeper ? num('technical', 'reflexes') : undefined,
        gk_handling: player.isGoalkeeper ? num('technical', 'handling') : undefined,
        gk_aerial: player.isGoalkeeper ? num('technical', 'aerial') : undefined,
    };
}

function playerModifiers(player: TeamPowerPlayerInput): number {
    return expFactor(player.experience) * mildFormFactor(player.form);
}

/**
 * Evaluate a squad's Best-11 instant playing strength (0–100+ scale) across
 * all 5 standard formations, excluding potential and core specialties.
 *
 * Severe injuries are excluded unless doing so leaves fewer than 11 players,
 * in which case the full senior roster is used as fallback so a club cannot
 * drop to an artificially low rating.
 */
export function calculateRosterPower(
    players: ReadonlyArray<TeamPowerPlayerInput | PlayerEntity>,
): number {
    if (!players || players.length === 0) return 0;

    const healthy = players.filter((p) => p.injuryState !== 'severe');
    const pool = healthy.length >= 11 ? healthy : players;

    const prepared = pool.map((p) => ({
        id: String(p.id),
        isGoalkeeper: !!p.isGoalkeeper,
        attrs: toSimAttrs(p),
        mod: playerModifiers(p),
    }));

    const gks = prepared.filter((p) => p.isGoalkeeper);
    const outfield = prepared.filter((p) => !p.isGoalkeeper);

    // Best GK score (0..100 * mod)
    let bestGkScore = 0;
    let bestGkId: string | null = null;
    for (const gk of gks) {
        const s = (gkRawRating(gk.attrs) / 2.0) * gk.mod;
        if (s > bestGkScore) {
            bestGkScore = s;
            bestGkId = gk.id;
        }
    }

    let bestFormationAvg = 0;

    for (const formationKey of FORMATION_KEYS) {
        const slots = FORMATIONS[formationKey].positions;
        const used = new Set<string>();
        let total = 0;

        if (bestGkId !== null) {
            total += bestGkScore;
            used.add(bestGkId);
        }

        // Greedy assignment per slot, matching `generateAutoLineup`
        for (const slotKey of slots) {
            const fitKey = SLOT_TO_FIT_POSITION[slotKey] ?? slotKey;
            let bestId: string | null = null;
            let bestScore = -1;

            for (const cand of outfield) {
                if (used.has(cand.id)) continue;
                const score = calculatePositionFit(cand.attrs, fitKey) * cand.mod;
                if (score > bestScore) {
                    bestScore = score;
                    bestId = cand.id;
                }
            }

            if (bestId !== null && bestScore > 0) {
                total += bestScore;
                used.add(bestId);
            }
        }

        const avg = total / 11;
        if (avg > bestFormationAvg) {
            bestFormationAvg = avg;
        }
    }

    return Math.round(bestFormationAvg * POWER_SCALE_FACTOR * 100) / 100;
}

export function calculateTeamPowerRating(
    rosterPower: number,
    perfDelta: number = 0,
): number {
    const r = Number.isFinite(rosterPower) ? Math.max(0, rosterPower) : DEFAULT_ROSTER_POWER;
    const d = Number.isFinite(perfDelta)
        ? clamp(perfDelta, PERF_DELTA_MIN, PERF_DELTA_MAX)
        : 0;
    return Math.round(Math.max(0, r + d) * 100) / 100;
}

/**
 * Expected match score E in (0, 1) from TeamPowerRating difference and home shift.
 *
 *   homeShift = +3.0 for non-neutral home, -3.0 for non-neutral away, 0 for neutral.
 */
export function calculateExpectedMatchScore(
    myPower: number,
    oppPower: number,
    homeShift: number = 0,
): number {
    const pSelf = Number.isFinite(myPower) ? myPower : DEFAULT_ROSTER_POWER;
    const pOpp = Number.isFinite(oppPower) ? oppPower : DEFAULT_ROSTER_POWER;
    const shift = Number.isFinite(homeShift) ? homeShift : 0;
    const diff = pSelf - pOpp + shift;
    const expected = 1 / (1 + Math.pow(10, -diff / POWER_EXPECTED_SCALE));
    return Math.round(expected * 10000) / 10000;
}

/**
 * Update bounded performance residual after a competitive match.
 */
export function calculateNextPerfDelta(
    currentPerfDelta: number,
    actualScore: 0 | 0.5 | 1,
    expectedScore: number,
): number {
    const cur = Number.isFinite(currentPerfDelta)
        ? clamp(currentPerfDelta, PERF_DELTA_MIN, PERF_DELTA_MAX)
        : 0;
    const exp = clamp(Number.isFinite(expectedScore) ? expectedScore : 0.5, 0.01, 0.99);
    const next = cur * PERF_DELTA_DECAY + PERF_DELTA_STEP * (actualScore - exp);
    return Math.round(clamp(next, PERF_DELTA_MIN, PERF_DELTA_MAX) * 1000) / 1000;
}

/**
 * Map expected match score E in (0, 1) to one of the 7 symmetric fan expectation tiers.
 */
export function getFanExpectation(expectedScore: number): FanExpectation {
    const e = clamp(Number.isFinite(expectedScore) ? expectedScore : 0.5, 0, 1);
    if (e >= 0.82) return FanExpectation.HEAVY_FAVORITES;
    if (e >= 0.68) return FanExpectation.CLEAR_FAVORITES;
    if (e >= 0.56) return FanExpectation.SLIGHT_FAVORITES;
    if (e > 0.44) return FanExpectation.EVENLY_MATCHED;
    if (e > 0.32) return FanExpectation.SLIGHT_UNDERDOGS;
    if (e > 0.18) return FanExpectation.CLEAR_UNDERDOGS;
    return FanExpectation.HEAVY_UNDERDOGS;
}

export function getFanExpectationTier(expectedScore: number): FanExpectationTier {
    return FAN_EXPECTATION_BY_CODE[getFanExpectation(expectedScore)];
}

export interface FanEmotionDeltaInput {
    /** 1 = win, 0.5 = draw, 0 = loss */
    actualScore: 0 | 0.5 | 1;
    /** Expected score E in (0, 1) */
    expectedScore: number;
    /** myGoals - oppGoals */
    goalDiff: number;
}

/**
 * Post-match fan emotion delta (integer on 0–100 fanEmotion scale).
 *
 * Symmetric and zero-inflation at E=0.5 (+7 / 0 / -7), with expectation-scaled
 * blowout bonus and psychological floors/ceilings (wins >= +1, losses <= 0).
 */
export function calculateFanEmotionDelta(input: FanEmotionDeltaInput): number {
    const e = clamp(
        Number.isFinite(input.expectedScore) ? input.expectedScore : 0.5,
        0.01,
        0.99,
    );
    const surprise = input.actualScore - e;

    let margin = 0;
    if (input.goalDiff >= 3) {
        margin = 4 * (1 - e);
    } else if (input.goalDiff <= -3) {
        margin = -4 * e;
    }

    let delta = Math.round(14 * surprise + margin);
    if (input.actualScore === 1) {
        delta = Math.max(1, delta);
    } else if (input.actualScore === 0) {
        delta = Math.min(0, delta);
    }
    return delta;
}

/**
 * Gentle reversion of fanEmotion toward 50, parameterized by settlement
 * frequency so compound weekly decay remains ~10%/week regardless of cadence.
 * Uses symmetric rounding around 50 (e.g. 100→97 / 0→3 per semi-weekly tick).
 */
export function calculateFanEmotionReversion(
    fanEmotion: number,
    ticksPerWeek: number = 2,
): number {
    const cur = clamp(Number.isFinite(fanEmotion) ? fanEmotion : 50, 0, 100);
    const safeTicks =
        Number.isFinite(ticksPerWeek) && ticksPerWeek > 0 ? ticksPerWeek : 2;
    const rate = 1 - Math.pow(0.9, 1 / safeTicks);
    const diff = 50 - cur;
    const step = Math.sign(diff) * Math.round(Math.abs(diff) * rate);
    return clamp(cur + step, 0, 100);
}

/**
 * Weekly gentle reversion of fanEmotion toward 50 (10% per week).
 */
export function calculateWeeklyFanEmotionReversion(fanEmotion: number): number {
    return calculateFanEmotionReversion(fanEmotion, 1);
}

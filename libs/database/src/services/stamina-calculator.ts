/**
 * Stamina Calculator - Pure calculation logic for stamina system
 * No database or NestJS dependencies - shareable between API and Settlement
 *
 * Continuous, non-piecewise first-order relaxation model (accepts decimal
 * `fractionalAge`, e.g. 23y 40d = 23.52):
 *
 * 1. Age training efficiency (Lorentzian peak at age 22, C^∞ smooth):
 *      f(age) = 1 / (1 + ((age - 22) / 10)^2)
 *    - 17y ≈ 0.800, 19y ≈ 0.917, 22y = 1.000 (peak), 23.52y ≈ 0.977,
 *      27y ≈ 0.800, 30y ≈ 0.610, 32y = 0.500, 34y ≈ 0.410, 36y ≈ 0.338.
 *
 * 2. Equilibrium target stamina (convex cost for high stamina):
 *      S_target = clamp(0, 8.99, 8.0 * (I * coachBonus * f(age) / 0.18)^(1 / 1.8))
 *    - Age 22 maintaining 8.0 stamina requires ~14.4% (Lv5) to 18.0% (no coach).
 *    - Age 32 at 30% intensity settles at ~7.23 (no coach) / ~7.81 (Lv3).
 *
 * 3. Weekly exponential relaxation toward S_target (α = 0.32):
 *      trainingEffect = α * S_target
 *      decay          = α * currentStamina
 *      netChange      = trainingEffect - decay = α * (S_target - currentStamina)
 *    - Reaches 90.1% of equilibrium in 6 weeks, 95.4% in 8 weeks, and 98.6%
 *      in 11 weeks (1 full season) from any starting stamina and any age.
 */

// Persistent-stamina ceiling on the native 0–8.99 scale (floor = tier 0..8
// in SKILL_TIERS). The DB column and weekly tick clamp at 8.99 so a player
// never stores 9.0 — the small gap (8.99 vs 9.0) leaves half-time recovery
// headroom inside the match engine. See engine/src/engine/classes/Team.ts.
export const STAMINA_MAX = 8.99;
export const STAMINA_MIN = 0;
export const PEAK_AGE = 22;

/** Half-width of the Lorentzian age-efficiency bell curve (in years). */
export const STAMINA_AGE_SPREAD = 10;

/** Anchor stamina level and intensity (at age 22, coachBonus = 1.0). */
export const STAMINA_REF_LEVEL = 8.0;
export const STAMINA_REF_INTENSITY = 0.18;

/** Convexity exponent linking training load to equilibrium stamina. */
export const STAMINA_CURVE_EXPONENT = 1.8;

/**
 * Weekly first-order relaxation rate α toward the equilibrium stamina.
 * With α = 0.32, any starting stamina closes 90.1% of the gap in 6 weeks
 * and 98.6% within one 11-week season, without overshoot or oscillation.
 */
export const STAMINA_CONVERGENCE_RATE = 0.32;

/** Backwards-compatible alias for the weekly proportional decay rate. */
export const BASE_DECAY_RATE = STAMINA_CONVERGENCE_RATE;

export interface StaminaResult {
    playerId: number;
    staminaBefore: number;
    staminaAfter: number;
    netChange: number;
    decay: number;
    trainingEffect: number;
}

/**
 * Continuous, non-piecewise stamina training efficiency for a decimal age.
 * Peaks at `PEAK_AGE` (22) = 1.0 and declines smoothly for older players
 * without cliff-drops (`f(32) = 0.50`, `f(34) ≈ 0.41`, `f(36) ≈ 0.34`).
 */
export function calculateStaminaAgeEfficiency(age: number): number {
    const u = (age - PEAK_AGE) / STAMINA_AGE_SPREAD;
    return 1 / (1 + u * u);
}

/**
 * Inverse age factor (`1 / efficiency`). Equals `1.0` at `PEAK_AGE` (22)
 * and rises smoothly away from peak age.
 */
export function calculateAgeFactor(age: number): number {
    const u = (age - PEAK_AGE) / STAMINA_AGE_SPREAD;
    return 1 + u * u;
}

/**
 * Compute the equilibrium (steady-state) stamina a player of the given
 * decimal age converges to under `(physicalIntensity, coachBonus)`.
 */
export function calculateTargetStamina(
    age: number,
    physicalIntensity: number,
    coachBonus: number = 1,
): number {
    if (
        !Number.isFinite(physicalIntensity) ||
        !Number.isFinite(coachBonus) ||
        physicalIntensity <= 0 ||
        coachBonus <= 0
    ) {
        return STAMINA_MIN;
    }
    const efficiency = calculateStaminaAgeEfficiency(age);
    const normalizedLoad =
        (physicalIntensity * coachBonus * efficiency) / STAMINA_REF_INTENSITY;
    const raw =
        STAMINA_REF_LEVEL * Math.pow(normalizedLoad, 1 / STAMINA_CURVE_EXPONENT);
    return Math.max(STAMINA_MIN, Math.min(STAMINA_MAX, raw));
}

/**
 * Normalized stamina magnitude used by proportional weekly decay.
 */
export function calculateStaminaFactor(currentStamina: number): number {
    if (!Number.isFinite(currentStamina)) return STAMINA_MIN;
    return Math.max(STAMINA_MIN, currentStamina);
}

/**
 * Calculate weekly stamina decay (`α * currentStamina`).
 * Age effects are captured continuously in `calculateTargetStamina` /
 * `calculateTrainingEffect`, so decay stays smooth and never causes
 * abrupt one-week cliffs for older players.
 */
export function calculateDecay(_age: number, currentStamina: number): number {
    return STAMINA_CONVERGENCE_RATE * calculateStaminaFactor(currentStamina);
}

/**
 * Calculate weekly stamina training gain (`α * S_target`).
 * `physicalIntensity` is in `[0, 1]`; `age` accepts decimal `fractionalAge`
 * and defaults to `PEAK_AGE` (22) for legacy 2-argument callers.
 */
export function calculateTrainingEffect(
    physicalIntensity: number,
    coachBonus: number,
    age: number = PEAK_AGE,
): number {
    return (
        STAMINA_CONVERGENCE_RATE *
        calculateTargetStamina(age, physicalIntensity, coachBonus)
    );
}

/**
 * Maximum storable stamina ceiling on the native 0–8.99 scale.
 * Age decline is governed organically by `calculateStaminaAgeEfficiency`
 * rather than an inverted linear cap that penalized 22-year-olds below 17-year-olds.
 */
export function calculateMaxStamina(_age: number): number {
    return STAMINA_MAX;
}

/**
 * Calculate weekly stamina change and return result.
 * When `currentStamina === calculateTargetStamina(...)`, `trainingEffect === decay`
 * and `netChange === 0`.
 */
export function calculateWeeklyStaminaChange(
    playerId: number,
    currentStamina: number,
    age: number,
    physicalIntensity: number,
    coachBonus: number,
): StaminaResult {
    const decay = calculateDecay(age, currentStamina);
    const trainingEffect = calculateTrainingEffect(
        physicalIntensity,
        coachBonus,
        age,
    );

    const netChange = trainingEffect - decay;
    const maxStamina = calculateMaxStamina(age);
    const staminaAfter = Math.max(
        STAMINA_MIN,
        Math.min(maxStamina, currentStamina + netChange),
    );

    return {
        playerId,
        staminaBefore: currentStamina,
        staminaAfter,
        netChange,
        decay,
        trainingEffect,
    };
}

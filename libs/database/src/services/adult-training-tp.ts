import {
  TRAINING_SETTINGS,
  getAgeTrainingFactor,
} from '../constants/training.constants';

/**
 * The senior training pool available to a player of `age`, in training
 * points per week, BEFORE the stamina/specialisation split.
 *
 * `TRAINING_SETTINGS.BASE_WEEKLY_TRAINING` (30/week) is deliberately the
 * *pool*: the senior weekly settlement splits it into a stamina share
 * (`staminaIntensity`) and a specialised share
 * (`(1 - staminaIntensity) * 0.5 * coachBonus`). Reading the pool is what
 * keeps the youth ceiling meaningful — a youth player may not out-train a
 * same-age senior for the same week regardless of how the senior coach
 * allocation happens to be configured that week.
 *
 * Extracted in M0 of RFC 0002 so the youth cap
 * (`0.95 * computeAdultTpForAge(age)`) and the senior settlement read the
 * same age curve. Two hand-written copies of `BASE * ageFactor` would drift
 * the moment one side retunes the curve.
 */
export function computeAdultTpForAge(age: number): number {
  const safeAge = Number.isFinite(age) ? age : TRAINING_SETTINGS.AGE_TRAINING_FACTOR.MIN_AGE;
  const raw = TRAINING_SETTINGS.BASE_WEEKLY_TRAINING * getAgeTrainingFactor(safeAge);
  return Math.round(raw * 100) / 100;
}

/**
 * Ceiling on a youth player's weekly training points: 95% of what a
 * same-age senior could bank with a FULL coaching setup (D9).
 *
 * The 1.25 factor is the senior ceiling, not an arbitrary boost: a senior's
 * specialised allowance is
 * (1 - staminaIntensity) * 0.5 * coachBonus * BASE * ageFactor, and the
 * maximum coachBonus is 1 + 5 levels * 0.05 = 1.25. Comparing a youth's
 * quality multipliers against the bare pool (no coach) would make every
 * mid-tier academy hit the cap at 16 and turn facility upgrades into dead
 * buttons.
 */
export function computeYouthTpCeiling(age: number): number {
  return (
    Math.round(
      computeAdultTpForAge(age) * ADULT_MAX_COACH_BONUS * YOUTH_TP_CEILING_RATIO * 100,
    ) / 100
  );
}

/** Highest coach bonus a senior specialist slot can produce (level 5). */
export const ADULT_MAX_COACH_BONUS = 1.25;

/** D9: a youth player may never fully match a same-age senior's week. */
export const YOUTH_TP_CEILING_RATIO = 0.95;

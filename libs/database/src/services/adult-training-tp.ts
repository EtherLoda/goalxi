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
 * A senior's specialised allowance is:
 *   `(1 - staminaIntensity) * coachBonus * BASE * ageFactor`
 * At `staminaIntensity = 0` and max Lv5 coach (`coachBonus = 1.25`), the
 * senior ceiling is `1.25 * computeAdultTpForAge(age)`. Multiplying
 * by `YOUTH_TP_CEILING_RATIO` (0.95) guarantees no youth academy setup can
 * ever out-train a same-age senior with a full coaching setup.
 */
export function computeYouthTpCeiling(age: number): number {
  return (
    Math.round(
      computeAdultTpForAge(age) *
        ADULT_SPECIALIZED_SPLIT *
        ADULT_MAX_COACH_BONUS *
        YOUTH_TP_CEILING_RATIO *
        100,
    ) / 100
  );
}

/**
 * Multiplier linking `BASE_WEEKLY_TRAINING` to specialised training.
 * Now `1.0` because `BASE_WEEKLY_TRAINING` (80 TP/wk) is already the direct
 * specialised base with no hidden 0.5 split.
 */
export const ADULT_SPECIALIZED_SPLIT = 1.0;

/** Highest coach bonus a senior specialist slot can produce (level 5). */
export const ADULT_MAX_COACH_BONUS = 1.25;

/** D9: a youth player may never fully match a same-age senior's week. */
export const YOUTH_TP_CEILING_RATIO = 0.95;

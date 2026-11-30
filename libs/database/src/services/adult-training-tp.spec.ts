import {
  ADULT_MAX_COACH_BONUS,
  ADULT_SPECIALIZED_SPLIT,
  computeAdultTpForAge,
  computeYouthTpCeiling,
  YOUTH_TP_CEILING_RATIO,
} from './adult-training-tp';
import { TRAINING_SETTINGS, getAgeTrainingFactor } from '../constants/training.constants';
import { calculateSpecializedTrainingPoints } from './training-calculator';

describe('computeAdultTpForAge', () => {
  it('is the full weekly pool at age 17 and below (age factor clamps at 1.0)', () => {
    const base = TRAINING_SETTINGS.BASE_WEEKLY_TRAINING;
    expect(computeAdultTpForAge(17)).toBeCloseTo(base, 2);
    expect(computeAdultTpForAge(14)).toBeCloseTo(base, 2);
  });

  it('matches BASE x getAgeTrainingFactor across the whole curve', () => {
    for (let age = 14; age <= 40; age += 1) {
      const expected = TRAINING_SETTINGS.BASE_WEEKLY_TRAINING * getAgeTrainingFactor(age);
      expect(computeAdultTpForAge(age)).toBeCloseTo(expected, 2);
    }
  });

  it('never increases with age', () => {
    let previous = Number.POSITIVE_INFINITY;
    for (let age = 14; age <= 40; age += 1) {
      const current = computeAdultTpForAge(age);
      expect(current).toBeLessThanOrEqual(previous + 1e-9);
      previous = current;
    }
  });

  it('equals the senior specialised allowance at 0% stamina and 1.0 coach bonus', () => {
    // With the redundant 0.5 split removed, staminaIntensity 0 and coachBonus 1
    // yield the exact weekly base pool `computeAdultTpForAge(age)`.
    for (const age of [15, 16, 17, 18, 19]) {
      const specialised = calculateSpecializedTrainingPoints(age, 0, 1, 1);
      expect(specialised).toBeCloseTo(computeAdultTpForAge(age), 2);
    }
  });

  it('treats non-finite ages as the minimum-age factor instead of NaN', () => {
    expect(computeAdultTpForAge(Number.NaN)).toBeCloseTo(
      TRAINING_SETTINGS.BASE_WEEKLY_TRAINING,
      2,
    );
  });

  it('caps youth at 95% of the same-age senior specialised ceiling with full coaching', () => {
    expect(YOUTH_TP_CEILING_RATIO).toBe(0.95);
    expect(ADULT_MAX_COACH_BONUS).toBe(1.25);
    expect(ADULT_SPECIALIZED_SPLIT).toBe(1.0);
    for (const age of [15, 16, 17, 18, 19]) {
      const fullCoachSpecialised =
        computeAdultTpForAge(age) * ADULT_SPECIALIZED_SPLIT * ADULT_MAX_COACH_BONUS;
      expect(computeYouthTpCeiling(age)).toBeLessThan(fullCoachSpecialised);
      expect(computeYouthTpCeiling(age)).toBeCloseTo(
        fullCoachSpecialised * YOUTH_TP_CEILING_RATIO,
        1,
      );
    }
  });

  it('leaves ample headroom for an academy at age 16 without clipping', () => {
    // At senior base 80 TP/wk and Lv5 coach (1.25), 95% ceiling = 95.0 TP/wk,
    // staying well above a 5-star Lv5 academy (~56.4 TP/wk at age 16).
    expect(computeYouthTpCeiling(16)).toBeGreaterThan(56);
    expect(computeYouthTpCeiling(16)).toBeCloseTo(95.0, 1);
  });
});

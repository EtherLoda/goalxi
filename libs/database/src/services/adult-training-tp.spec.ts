import {
  ADULT_MAX_COACH_BONUS,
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

  it('equals the senior specialised allowance when the whole pool is specialised', () => {
    // staminaIntensity 0 and coachBonus 2 collapse the senior split back to
    // (1 - 0) * 0.5 * 2 = 1, i.e. the full pool. If a future retune breaks
    // that identity, the youth cap is silently comparing different bases.
    for (const age of [15, 16, 17, 18, 19]) {
      const specialised = calculateSpecializedTrainingPoints(age, 0, 2, 1);
      expect(specialised).toBeCloseTo(computeAdultTpForAge(age), 2);
    }
  });

  it('treats non-finite ages as the minimum-age factor instead of NaN', () => {
    expect(computeAdultTpForAge(Number.NaN)).toBeCloseTo(
      TRAINING_SETTINGS.BASE_WEEKLY_TRAINING,
      2,
    );
  });

  it('caps youth at 95% of the same-age senior pool with full coaching', () => {
    expect(YOUTH_TP_CEILING_RATIO).toBe(0.95);
    expect(ADULT_MAX_COACH_BONUS).toBe(1.25);
    for (const age of [15, 16, 17, 18, 19]) {
      const fullCoachPool = computeAdultTpForAge(age) * ADULT_MAX_COACH_BONUS;
      expect(computeYouthTpCeiling(age)).toBeLessThan(fullCoachPool);
      expect(computeYouthTpCeiling(age)).toBeCloseTo(
        fullCoachPool * YOUTH_TP_CEILING_RATIO,
        1,
      );
    }
  });

  it('leaves headroom for a mid-tier academy at age 16', () => {
    // Design worked example (blueprint 4.1; facility removed 2026-11-18):
    // 16yo at a 3-star academy with a level-3 youth coach reaches 29.57
    // TP/week. A cap of 28.5 would silently clip it and make the coach
    // upgrade worthless.
    expect(computeYouthTpCeiling(16)).toBeGreaterThan(29.57);
    expect(computeYouthTpCeiling(16)).toBeCloseTo(35.63, 1);
  });
});

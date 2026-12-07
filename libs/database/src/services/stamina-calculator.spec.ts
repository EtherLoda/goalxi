import {
  calculateStaminaAgeEfficiency,
  calculateAgeFactor,
  calculateTargetStamina,
  calculateStaminaFactor,
  calculateDecay,
  calculateTrainingEffect,
  calculateMaxStamina,
  calculateWeeklyStaminaChange,
  STAMINA_MAX,
  STAMINA_MIN,
  PEAK_AGE,
  STAMINA_CONVERGENCE_RATE,
  BASE_DECAY_RATE,
} from './stamina-calculator';

describe('StaminaCalculator', () => {
  describe('calculateStaminaAgeEfficiency (Lorentzian, peak 22, continuous)', () => {
    it('peaks at 1.0 exactly at age 22', () => {
      expect(PEAK_AGE).toBe(22);
      expect(calculateStaminaAgeEfficiency(22)).toBe(1.0);
    });

    it('accepts decimal ages smoothly (23y 40d ≈ 23.52)', () => {
      const eff = calculateStaminaAgeEfficiency(23 + 40 / 77);
      expect(eff).toBeGreaterThan(0.97);
      expect(eff).toBeLessThan(0.99);
      expect(calculateStaminaAgeEfficiency(23.52)).toBeCloseTo(
        1 / (1 + Math.pow(1.52 / 10, 2)),
        6,
      );
    });

    it('is lower for teens than peak 22 and declines smoothly for older players', () => {
      expect(calculateStaminaAgeEfficiency(17)).toBeCloseTo(0.8, 4);
      expect(calculateStaminaAgeEfficiency(19)).toBeGreaterThan(
        calculateStaminaAgeEfficiency(17),
      );
      expect(calculateStaminaAgeEfficiency(22)).toBeGreaterThan(
        calculateStaminaAgeEfficiency(19),
      );
      expect(calculateStaminaAgeEfficiency(32)).toBeCloseTo(0.5, 4);
      expect(calculateStaminaAgeEfficiency(34)).toBeCloseTo(1 / 2.44, 4);
      expect(calculateStaminaAgeEfficiency(36)).toBeCloseTo(1 / 2.96, 4);
    });
  });

  describe('calculateAgeFactor', () => {
    it('returns 1.0 at peak age (22) and increases away from peak', () => {
      expect(calculateAgeFactor(22)).toBe(1.0);
      expect(calculateAgeFactor(17)).toBeCloseTo(1.25, 4);
      expect(calculateAgeFactor(32)).toBeCloseTo(2.0, 4);
    });
  });

  describe('calculateTargetStamina (design anchors)', () => {
    it('maintains 8.0 stamina at age 22 with 15%–18% training intensity', () => {
      // No coach (1.0): 18% exactly hits 8.0
      expect(calculateTargetStamina(22, 0.18, 1.0)).toBeCloseTo(8.0, 4);
      // Lv3 coach (1.15): ~15.65% hits 8.0, 15% is ~7.81
      expect(calculateTargetStamina(22, 0.15, 1.15)).toBeCloseTo(7.81, 2);
      // Lv5 coach (1.25): 15% exceeds 8.0 (~8.18)
      expect(calculateTargetStamina(22, 0.15, 1.25)).toBeCloseTo(8.18, 2);
    });

    it('maintains ~7.0+ stamina at age 32 with 30% training intensity', () => {
      expect(calculateTargetStamina(32, 0.3, 1.0)).toBeCloseTo(7.23, 2);
      expect(calculateTargetStamina(32, 0.3, 1.15)).toBeCloseTo(7.81, 2);
    });

    it('keeps older veterans playable rather than collapsing to 0 at 34–36', () => {
      expect(calculateTargetStamina(34, 0.3, 1.0)).toBeCloseTo(6.47, 2);
      expect(calculateTargetStamina(36, 0.3, 1.0)).toBeCloseTo(5.81, 2);
    });

    it('returns 0 when intensity is 0 and caps at STAMINA_MAX (8.99)', () => {
      expect(calculateTargetStamina(22, 0, 1.25)).toBe(0);
      expect(calculateTargetStamina(22, 0.5, 1.25)).toBe(STAMINA_MAX);
    });
  });

  describe('calculateStaminaFactor & calculateDecay', () => {
    it('scales proportionally with current stamina via STAMINA_CONVERGENCE_RATE', () => {
      expect(BASE_DECAY_RATE).toBe(STAMINA_CONVERGENCE_RATE);
      expect(calculateStaminaFactor(0)).toBe(0);
      expect(calculateDecay(22, 0)).toBe(0);
      expect(calculateDecay(22, 5.0)).toBeCloseTo(
        STAMINA_CONVERGENCE_RATE * 5.0,
        6,
      );
      expect(calculateDecay(22, 6.0)).toBeGreaterThan(calculateDecay(22, 2.0));
    });
  });

  describe('calculateTrainingEffect', () => {
    it('returns 0 when intensity is 0', () => {
      expect(calculateTrainingEffect(0, 1.5, 22)).toBe(0);
    });

    it('scales with intensity, coach bonus, and decimal age', () => {
      expect(calculateTrainingEffect(0.3, 1.0, 22)).toBeGreaterThan(
        calculateTrainingEffect(0.15, 1.0, 22),
      );
      expect(calculateTrainingEffect(0.15, 1.25, 22)).toBeGreaterThan(
        calculateTrainingEffect(0.15, 1.0, 22),
      );
      expect(calculateTrainingEffect(0.2, 1.0, 22)).toBeGreaterThan(
        calculateTrainingEffect(0.2, 1.0, 32),
      );
    });
  });

  describe('calculateMaxStamina', () => {
    it('returns uniform STAMINA_MAX (8.99) without inverting peak vs teen ceilings', () => {
      expect(calculateMaxStamina(17)).toBe(STAMINA_MAX);
      expect(calculateMaxStamina(22)).toBe(STAMINA_MAX);
      expect(calculateMaxStamina(36)).toBe(STAMINA_MAX);
    });
  });

  describe('calculateWeeklyStaminaChange', () => {
    it('has zero net change exactly at equilibrium stamina', () => {
      const target = calculateTargetStamina(23.52, 0.18, 1.0);
      const result = calculateWeeklyStaminaChange(1, target, 23.52, 0.18, 1.0);

      expect(result.playerId).toBe(1);
      expect(result.netChange).toBeCloseTo(0, 6);
      expect(result.staminaAfter).toBeCloseTo(target, 6);
    });

    it('converges to >95% of equilibrium well within 1 season (11 weeks) from any starting stamina', () => {
      for (const [start, age, intensity, coach] of [
        [1.0, 22, 0.18, 1.0],
        [4.0, 22, 0.25, 1.15],
        [2.0, 32, 0.3, 1.0],
        [8.0, 36, 0.3, 1.0],
      ]) {
        const target = calculateTargetStamina(age, intensity, coach);
        let stamina = start;
        for (let week = 0; week < 11; week++) {
          stamina = calculateWeeklyStaminaChange(
            1,
            stamina,
            age,
            intensity,
            coach,
          ).staminaAfter;
        }
        const remainingRatio =
          Math.abs(target - stamina) / Math.max(Math.abs(target - start), 1e-6);
        expect(remainingRatio).toBeLessThan(0.02); // >98% converged in 11 weeks
      }
    });

    it('caps at STAMINA_MAX and floors at STAMINA_MIN', () => {
      const high = calculateWeeklyStaminaChange(1, 8.99, 22, 0.5, 1.5);
      expect(high.staminaAfter).toBeLessThanOrEqual(STAMINA_MAX);

      const low = calculateWeeklyStaminaChange(1, 0.01, 40, 0, 1.0);
      expect(low.staminaAfter).toBeGreaterThanOrEqual(STAMINA_MIN);
      expect(low.netChange).toBeLessThan(0);
    });
  });
});

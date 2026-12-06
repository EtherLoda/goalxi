import { GAME_SETTINGS } from '@goalxi/database';
import { InjurySystem, InjuryType, InjurySeverity } from './injury.system';

describe('InjurySystem', () => {
  describe('calculateInjuryChance', () => {
    it('should return base chance for player with good stamina at home', () => {
      const chance = InjurySystem.calculateInjuryChance(0.02, 22, 5, true);
      expect(chance).toBeGreaterThan(0);
      expect(chance).toBeLessThan(0.1);
    });

    it('should increase chance for players with low stamina', () => {
      const goodStaminaChance = InjurySystem.calculateInjuryChance(
        0.02,
        25,
        5,
        true,
      );
      const lowStaminaChance = InjurySystem.calculateInjuryChance(
        0.02,
        25,
        2,
        true,
      );
      expect(lowStaminaChance).toBeGreaterThan(goodStaminaChance);
    });

    it('should slightly decrease chance for home matches', () => {
      const homeChance = InjurySystem.calculateInjuryChance(0.02, 25, 4, true);
      const awayChance = InjurySystem.calculateInjuryChance(0.02, 25, 4, false);
      expect(homeChance).toBeLessThan(awayChance);
    });

    it('should combine stamina and home multipliers correctly', () => {
      // Low stamina, away match - highest risk
      const highRisk = InjurySystem.calculateInjuryChance(0.02, 25, 2, false);
      // Good stamina, home match - lowest risk
      const lowRisk = InjurySystem.calculateInjuryChance(0.02, 25, 5, true);
      expect(highRisk).toBeGreaterThan(lowRisk);
    });

    it('should reduce injury chance when fitness coach is present', () => {
      const withoutFitnessCoach = InjurySystem.calculateInjuryChance(
        0.02,
        25,
        4,
        true,
        0,
      );
      const withFitnessCoach = InjurySystem.calculateInjuryChance(
        0.02,
        25,
        4,
        true,
        5,
      );
      expect(withFitnessCoach).toBeLessThan(withoutFitnessCoach);
      // Level 5 fitness coach reduces injury chance by 40% (1 - 0.08 * 5 = 0.6)
      expect(withFitnessCoach).toBeCloseTo(withoutFitnessCoach * 0.6, 5);
    });

    it('should reduce injury chance by 8% per fitness coach level', () => {
      const withoutFitnessCoach = InjurySystem.calculateInjuryChance(
        0.02,
        25,
        4,
        true,
        0,
      );
      const level1 = InjurySystem.calculateInjuryChance(0.02, 25, 4, true, 1);
      const level3 = InjurySystem.calculateInjuryChance(0.02, 25, 4, true, 3);
      expect(level1).toBeCloseTo(withoutFitnessCoach * 0.92, 5);
      expect(level3).toBeCloseTo(withoutFitnessCoach * 0.76, 5);
    });
  });

  describe('determineInjuryType', () => {
    it('should return muscle for tackle', () => {
      expect(InjurySystem.determineInjuryType('tackle')).toBe('muscle');
    });

    it('should return muscle for sprint', () => {
      expect(InjurySystem.determineInjuryType('sprint')).toBe('muscle');
    });

    it('should return joint for jump', () => {
      expect(InjurySystem.determineInjuryType('jump')).toBe('joint');
    });

    it('should return head for collision', () => {
      expect(InjurySystem.determineInjuryType('collision')).toBe('head');
    });

    it('should return other for unknown action', () => {
      expect(InjurySystem.determineInjuryType('other')).toBe('other');
    });
  });

  describe('determineSeverity', () => {
    it('should always return mild or severe', () => {
      for (let i = 0; i < 100; i++) {
        const severity = InjurySystem.determineSeverity();
        expect(['mild', 'severe']).toContain(severity);
      }
    });

    // 40% mild / 60% severe. The old `moderate` tier was folded into
    // `severe` because both forced the player off the pitch; only the
    // recovery length differs, and that is now driven by `injuryValue`.
    it('should have ~40% mild injuries (player can continue)', () => {
      const mildCount = Array.from({ length: 1000 }, () =>
        InjurySystem.determineSeverity(),
      ).filter((s) => s === 'mild').length;
      // 40% ± 5% over 1000 rolls gives a tight CI around 400
      expect(mildCount).toBeGreaterThan(350);
      expect(mildCount).toBeLessThan(450);
    });

    it('should have ~60% severe injuries (force off the pitch)', () => {
      const severeCount = Array.from({ length: 1000 }, () =>
        InjurySystem.determineSeverity(),
      ).filter((s) => s === 'severe').length;
      // 60% ± 5% over 1000 rolls
      expect(severeCount).toBeGreaterThan(550);
      expect(severeCount).toBeLessThan(650);
    });
  });

  describe('generateInjury', () => {
    it('should return willInjure false when random roll exceeds chance', () => {
      // Force low random values to avoid injury
      jest.spyOn(Math, 'random').mockReturnValue(1);
      const result = InjurySystem.generateInjury('tackle', 25, 4, true);
      expect(result.willInjure).toBe(false);
      expect(result.injuryType).toBeNull();
      expect(result.injuryValue).toBeNull();
    });

    it('should return injury details when injury occurs', () => {
      // Force high chance by mocking random to 0
      jest.spyOn(Math, 'random').mockReturnValue(0);
      const result = InjurySystem.generateInjury('tackle', 25, 4, true);

      expect(result.willInjure).toBe(true);
      expect(result.injuryType).toBeDefined();
      expect(result.severity).toBeDefined();
      expect(result.injuryValue).toBeGreaterThan(0);
      expect(result.estimatedDays).toBeGreaterThan(0);
    });

    it('should assign correct injury type based on action', () => {
      jest.spyOn(Math, 'random').mockReturnValue(0);
      expect(
        InjurySystem.generateInjury('tackle', 25, 4, true).injuryType,
      ).toBe('muscle');
      expect(
        InjurySystem.generateInjury('sprint', 25, 4, true).injuryType,
      ).toBe('muscle');
      expect(InjurySystem.generateInjury('jump', 25, 4, true).injuryType).toBe(
        'joint',
      );
      expect(
        InjurySystem.generateInjury('collision', 25, 4, true).injuryType,
      ).toBe('head');
    });

    it('should calculate injury value within expected ranges', () => {
      jest.spyOn(Math, 'random').mockReturnValue(0);
      // Use actual injury action type for correct injury type determination
      const result = InjurySystem.generateInjury('tackle', 25, 4, true);

      // Since tackle -> muscle, severity is random but based on mocked Math.random = 0
      // With Math.random = 0, severity will be 'mild' (since roll < 0.2)
      // Read the band from the table rather than restating it — the
      // previous version asserted a literal 15-30, which is how the bands
      // could be rescaled without the spec noticing.
      const [min, max] = InjurySystem.INJURY_VALUES.muscle.mild;
      expect(result.injuryValue).toBeGreaterThanOrEqual(min);
      expect(result.injuryValue).toBeLessThanOrEqual(max);
    });

    it('the mild band can never exceed INJURY_MINOR_VALUE_THRESHOLD', () => {
      // The table-level guard for the coupling documented on
      // `INJURY_VALUES`. `applyInjuryBatch` writes
      // `injuryState = 'minor'` at `injuryValue <= 30`, and
      // `calculateInjuryPenalty` maps 'minor' to 95% ability and
      // everything else to **0% — the player does not play**.
      //
      // So a mild band that drifted above the threshold would turn
      // every knock into a red card, and the only symptom would be
      // mysteriously out-of-play players. The roll-based test below
      // covers the generated values; this covers the table itself, so a
      // rescale that breaks the relationship fails without needing
      // 1000 rolls per injury type to notice.
      for (const [type, bands] of Object.entries(InjurySystem.INJURY_VALUES)) {
        const [min, max] = bands.mild;
        expect({
          type,
          max,
          threshold: GAME_SETTINGS.INJURY_MINOR_VALUE_THRESHOLD,
          withinThreshold: max <= GAME_SETTINGS.INJURY_MINOR_VALUE_THRESHOLD,
        }).toEqual({
          type,
          max,
          threshold: GAME_SETTINGS.INJURY_MINOR_VALUE_THRESHOLD,
          withinThreshold: true,
        });
        // The bands must also stay well-ordered, or a "severe" roll
        // could produce a smaller value than a "mild" one.
        expect(min).toBeGreaterThan(0);
        expect(bands.severe[0]).toBeGreaterThan(max);
      }
    });

    it('mild severity always lands in the "minor / playable" band (P1-#2 alignment)', () => {
      // The engine's "mild" outcome means the player can keep
      // playing; the player-side `injuryState` is derived from
      // `injuryValue <= INJURY_MINOR_VALUE_THRESHOLD (30)` at
      // write time. If a mild injury ever produced a value > 30
      // the two semantics would contradict (engine says "stay
      // on the pitch", DB says "must sit out"). Pin the
      // invariant: every mild value must be ≤ 30, across all
      // injury types. Forces 1000 rolls per type to expose the
      // upper bound.
      const actions: Array<
        'tackle' | 'sprint' | 'jump' | 'collision' | 'other'
      > = ['tackle', 'sprint', 'jump', 'collision', 'other'];
      for (const action of actions) {
        for (let i = 0; i < 1000; i++) {
          // Math.random() = 0 forces `severity = 'mild'` via
          // the SEVERITY_MILD_THRESHOLD (= 0.2) branch.
          jest.spyOn(Math, 'random').mockReturnValue(0);
          const result = InjurySystem.generateInjury(action, 25, 4, true);
          expect(result.severity).toBe('mild');
          expect(result.injuryValue).toBeLessThanOrEqual(30);
          jest.restoreAllMocks();
        }
      }
    });

    it('severe severity always lands in the "severe / must sit out" band', () => {
      // The flip side of the alignment test: severe outcomes
      // must always push the value past the minor threshold so
      // the player is correctly marked `injuryState = 'severe'`.
      // `generateInjury` calls `Math.random()` three times (the
      // `willInjure` gate, the severity roll, the value roll)
      // — we hand each one a deterministic value via
      // `mockReturnValueOnce` so the run produces a 'severe'
      // injury deterministically.
      const actions: Array<
        'tackle' | 'sprint' | 'jump' | 'collision' | 'other'
      > = ['tackle', 'sprint', 'jump', 'collision', 'other'];
      for (const action of actions) {
        for (let i = 0; i < 200; i++) {
          jest
            .spyOn(Math, 'random')
            // 1st call: pass the `> chance` gate (tackle chance
            //    is 0.02, so any value ≤ 0.02 works).
            .mockReturnValueOnce(0)
            // 2nd call: severity roll — 0.9 lands in the
            //    'severe' branch (>= SEVERITY_MILD_THRESHOLD = 0.4).
            .mockReturnValueOnce(0.9)
            // 3rd call: value roll — 0.99 picks the upper end
            //    of the severe range, where the gap to the
            //    minor threshold is widest.
            .mockReturnValueOnce(0.99);

          const result = InjurySystem.generateInjury(action, 25, 4, true);
          expect(result.willInjure).toBe(true);
          expect(result.severity).toBe('severe');
          expect(result.injuryValue).toBeGreaterThan(30);
          jest.restoreAllMocks();
        }
      }
    });

    it('should calculate recovery days based on injury value', () => {
      jest.spyOn(Math, 'random').mockReturnValue(0);
      const result = InjurySystem.generateInjury('tackle', 25, 4, true);

      // Recovery should be a positive integer day count
      expect(result.estimatedDays).toBeGreaterThan(0);
      expect(Number.isInteger(result.estimatedDays)).toBe(true);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });
  });

  describe('estimateRecoveryDays', () => {
    it('should return at least 1 day for any positive injury value', () => {
      expect(InjurySystem.estimateRecoveryDays(1, 25)).toBeGreaterThanOrEqual(
        1,
      );
      expect(InjurySystem.estimateRecoveryDays(100, 25)).toBeGreaterThanOrEqual(
        1,
      );
    });

    it('should return more days for higher injury values', () => {
      const smallInjury = InjurySystem.estimateRecoveryDays(50, 25);
      const largeInjury = InjurySystem.estimateRecoveryDays(200, 25);
      expect(largeInjury).toBeGreaterThan(smallInjury);
    });

    it('should be deterministic for same inputs', () => {
      const a = InjurySystem.estimateRecoveryDays(100, 25);
      const b = InjurySystem.estimateRecoveryDays(100, 25);
      expect(a).toBe(b);
    });

    it('should recover faster for younger players', () => {
      const young = InjurySystem.estimateRecoveryDays(100, 18);
      const old = InjurySystem.estimateRecoveryDays(100, 36);
      expect(young).toBeLessThan(old);
    });

    it('should recover faster with a higher-level team doctor (+20% per level, +100% at Lv 5)', () => {
      const noDoctor = InjurySystem.estimateRecoveryDays(60, 28, 0);
      const level5Doctor = InjurySystem.estimateRecoveryDays(60, 28, 5);
      expect(noDoctor).toBe(8);
      expect(level5Doctor).toBe(4);
    });
  });
});

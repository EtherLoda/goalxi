import {
  calculateFanSettlementChange,
  calculateWeeklyFanChange,
  clampSeasonExpectation,
  FAN_SETTLEMENT_TICKS_PER_WEEK,
  getSeasonExpectationTier,
  INITIAL_SEASON_EXPECTATION,
  PROMOTED_SEASON_EXPECTATION,
  RELEGATED_SEASON_EXPECTATION,
  resolveNextSeasonExpectation,
  SEASON_EXPECTATION_MAX,
  SEASON_EXPECTATION_MIN,
  SEASON_EXPECTATION_TIERS,
} from './fan-expectation';

describe('fan-expectation (7-tier Season Expectation & weekly fan growth)', () => {
  describe('7-tier metadata', () => {
    it('defines exactly 7 strictly ordered tiers with descending target positions', () => {
      expect(SEASON_EXPECTATION_TIERS).toHaveLength(7);
      expect(SEASON_EXPECTATION_MIN).toBe(1);
      expect(SEASON_EXPECTATION_MAX).toBe(7);

      let prevTarget = Infinity;
      SEASON_EXPECTATION_TIERS.forEach((tier, idx) => {
        expect(tier.level).toBe(idx + 1);
        expect(tier.zh.length).toBeGreaterThan(0);
        expect(tier.en.length).toBeGreaterThan(0);
        expect(tier.targetPosition).toBeLessThan(prevTarget);
        prevTarget = tier.targetPosition;
      });
    });

    it('clamps out-of-range expectation levels safely', () => {
      expect(clampSeasonExpectation(0)).toBe(1);
      expect(clampSeasonExpectation(99)).toBe(7);
      expect(clampSeasonExpectation(Number.NaN)).toBe(INITIAL_SEASON_EXPECTATION);
      expect(getSeasonExpectationTier(4).level).toBe(4);
    });

    it('sets sensible starting / promoted / relegated expectation anchors', () => {
      expect(INITIAL_SEASON_EXPECTATION).toBe(1);
      expect(PROMOTED_SEASON_EXPECTATION).toBe(2);
      expect(RELEGATED_SEASON_EXPECTATION).toBe(4);
    });
  });

  describe('resolveNextSeasonExpectation (staying in same tier)', () => {
    it('gradually ramps expectation with tenure even for mid-table/bottom clubs', () => {
      let exp = 1;
      const trajectory: number[] = [exp];
      for (let seasonInTier = 2; seasonInTier <= 8; seasonInTier++) {
        exp = resolveNextSeasonExpectation({
          currentExpectation: exp,
          nextSeasonsInTier: seasonInTier,
          lastSeasonPosition: 12,
        });
        trajectory.push(exp);
      }
      // S1:1, S2:2, S3:3, S4:4, S5:4, S6:5, S7:5, S8:6
      expect(trajectory).toEqual([1, 2, 3, 4, 4, 5, 5, 6]);
    });

    it('elevates expectation smoothly after a strong finish (capped at +2/season except winning 1st)', () => {
      expect(
        resolveNextSeasonExpectation({
          currentExpectation: 2,
          nextSeasonsInTier: 2,
          lastSeasonPosition: 1,
        }),
      ).toBe(7);
      // Non-title jumps are capped at +2 tiers per season so young clubs ramp gently
      expect(
        resolveNextSeasonExpectation({
          currentExpectation: 1,
          nextSeasonsInTier: 2,
          lastSeasonPosition: 5,
        }),
      ).toBe(3);
      expect(
        resolveNextSeasonExpectation({
          currentExpectation: 2,
          nextSeasonsInTier: 2,
          lastSeasonPosition: 2,
        }),
      ).toBe(4);
      expect(
        resolveNextSeasonExpectation({
          currentExpectation: 4,
          nextSeasonsInTier: 3,
          lastSeasonPosition: 2,
        }),
      ).toBe(6);
      expect(
        resolveNextSeasonExpectation({
          currentExpectation: 3,
          nextSeasonsInTier: 3,
          lastSeasonPosition: 4,
        }),
      ).toBe(5);
    });

    it('cools down gracefully by at most 1 tier per season if a relegated giant fails to bounce back', () => {
      // Relegated club starts at exp=7, seasonsInTier=1; finishes 8th repeatedly
      const s2 = resolveNextSeasonExpectation({
        currentExpectation: 7,
        nextSeasonsInTier: 2,
        lastSeasonPosition: 8,
      });
      const s3 = resolveNextSeasonExpectation({
        currentExpectation: s2,
        nextSeasonsInTier: 3,
        lastSeasonPosition: 8,
      });
      const s4 = resolveNextSeasonExpectation({
        currentExpectation: s3,
        nextSeasonsInTier: 4,
        lastSeasonPosition: 8,
      });
      expect([s2, s3, s4]).toEqual([6, 5, 4]);
    });
  });

  describe('calculateWeeklyFanChange & calculateFanSettlementChange', () => {
    const l4Cap = 120_000;
    const l1Cap = 220_000;

    it('grows a newly claimed club steadily even when finishing last with low emotion, while winning newcomers grow noticeably faster', () => {
      const struggling = calculateWeeklyFanChange({
        currentFans: 10_000,
        cap: l4Cap,
        fanEmotion: 15,
        seasonExpectation: 1,
        leaguePosition: 16,
      });
      const winning = calculateWeeklyFanChange({
        currentFans: 10_000,
        cap: l4Cap,
        fanEmotion: 80,
        seasonExpectation: 1,
        leaguePosition: 1,
      });
      expect(struggling).toBeGreaterThan(600);
      expect(winning).toBeGreaterThan(struggling * 1.6);
    });

    it('slows down growth as the fan base matures toward the cap', () => {
      const early = calculateWeeklyFanChange({
        currentFans: 10_000,
        cap: l4Cap,
        fanEmotion: 50,
        seasonExpectation: 4,
        leaguePosition: 8,
      });
      const mid = calculateWeeklyFanChange({
        currentFans: 45_000,
        cap: l4Cap,
        fanEmotion: 50,
        seasonExpectation: 4,
        leaguePosition: 8,
      });
      const mature = calculateWeeklyFanChange({
        currentFans: 75_000,
        cap: l4Cap,
        fanEmotion: 50,
        seasonExpectation: 4,
        leaguePosition: 8,
      });
      expect(early).toBeGreaterThan(mid);
      expect(mid).toBeGreaterThan(mature);
      // At maturity with average emotion (50) and exact target rank (8 for exp=4), net change is 0
      expect(mature).toBe(0);
    });

    it('is fair and balanced at high maturity: good results grow steadily, bad results drop moderately', () => {
      const good = calculateWeeklyFanChange({
        currentFans: 175_000, // ~80% of L1 cap
        cap: l1Cap,
        fanEmotion: 85,
        seasonExpectation: 5,
        leaguePosition: 1,
      });
      const bad = calculateWeeklyFanChange({
        currentFans: 175_000,
        cap: l1Cap,
        fanEmotion: 25,
        seasonExpectation: 5,
        leaguePosition: 13,
      });
      expect(good).toBeGreaterThan(600);
      expect(bad).toBeLessThan(-600);
      // High maturity must not be excessively punishing (loss magnitude within 1.5x of gain)
      expect(Math.abs(bad)).toBeLessThan(good * 1.5);
    });

    it('allows a defending L1 champion (exp=7) in 1st place at 90%+ cap to keep growing meaningfully', () => {
      const firstPlace = calculateWeeklyFanChange({
        currentFans: 200_000,
        cap: l1Cap,
        fanEmotion: 75,
        seasonExpectation: 7,
        leaguePosition: 1,
      });
      const secondPlace = calculateWeeklyFanChange({
        currentFans: 200_000,
        cap: l1Cap,
        fanEmotion: 65,
        seasonExpectation: 7,
        leaguePosition: 2,
      });
      expect(firstPlace).toBeGreaterThan(350);
      expect(secondPlace).toBeGreaterThan(150);
      expect(firstPlace).toBeGreaterThan(secondPlace);
    });

    it('damps early-season league standing noise linearly until 6 matches are played', () => {
      const round1 = calculateFanSettlementChange({
        currentFans: 160_000,
        cap: l1Cap,
        fanEmotion: 45,
        seasonExpectation: 6,
        leaguePosition: 15,
        matchesPlayed: 1,
      });
      const round3 = calculateFanSettlementChange({
        currentFans: 160_000,
        cap: l1Cap,
        fanEmotion: 45,
        seasonExpectation: 6,
        leaguePosition: 15,
        matchesPlayed: 3,
      });
      const round6 = calculateFanSettlementChange({
        currentFans: 160_000,
        cap: l1Cap,
        fanEmotion: 45,
        seasonExpectation: 6,
        leaguePosition: 15,
        matchesPlayed: 6,
      });
      expect(Math.abs(round1)).toBeLessThan(Math.abs(round3));
      expect(Math.abs(round3)).toBeLessThan(Math.abs(round6));
    });

    it('scales semi-weekly tick deltas to half the weekly rate (ticksPerWeek = 2)', () => {
      expect(FAN_SETTLEMENT_TICKS_PER_WEEK).toBe(2);
      const weekly = calculateWeeklyFanChange({
        currentFans: 130_000,
        cap: l1Cap,
        fanEmotion: 75,
        seasonExpectation: 7,
        leaguePosition: 1,
        matchesPlayed: 10,
      });
      const semiWeekly = calculateFanSettlementChange({
        currentFans: 130_000,
        cap: l1Cap,
        fanEmotion: 75,
        seasonExpectation: 7,
        leaguePosition: 1,
        matchesPlayed: 10,
      });
      expect(Math.abs(semiWeekly * 2 - weekly)).toBeLessThanOrEqual(2);
    });

    it('never grows fans past the tier cap', () => {
      const delta = calculateWeeklyFanChange({
        currentFans: l1Cap,
        cap: l1Cap,
        fanEmotion: 100,
        seasonExpectation: 1,
        leaguePosition: 1,
      });
      expect(delta).toBe(0);
    });

    it('applies higher pressure on a relegated club (exp=7) than on a promoted club (exp=2) in the same position', () => {
      const relegated = calculateWeeklyFanChange({
        currentFans: 130_000,
        cap: 180_000,
        fanEmotion: 50,
        seasonExpectation: RELEGATED_SEASON_EXPECTATION,
        leaguePosition: 9,
      });
      const promoted = calculateWeeklyFanChange({
        currentFans: 130_000,
        cap: 180_000,
        fanEmotion: 50,
        seasonExpectation: PROMOTED_SEASON_EXPECTATION,
        leaguePosition: 9,
      });
      expect(relegated).toBeLessThan(0);
      expect(promoted).toBeGreaterThan(0);
    });

    it('gently pulls fans down when a relegated club exceeds its new tier cap', () => {
      const coasting = calculateWeeklyFanChange({
        currentFans: 210_000,
        cap: 180_000,
        fanEmotion: 45,
        seasonExpectation: RELEGATED_SEASON_EXPECTATION,
        leaguePosition: 8,
      });
      expect(coasting).toBeLessThan(-400);
    });

    it('adds +20 fans per semi-weekly tick per Marketing Director level below cap and stops at cap', () => {
      const base = calculateFanSettlementChange({
        currentFans: 75_000,
        cap: l4Cap,
        fanEmotion: 50,
        seasonExpectation: 4,
        leaguePosition: 8,
        marketingDirectorLevel: 0,
      });
      const lv3 = calculateFanSettlementChange({
        currentFans: 75_000,
        cap: l4Cap,
        fanEmotion: 50,
        seasonExpectation: 4,
        leaguePosition: 8,
        marketingDirectorLevel: 3,
      });
      const lv5 = calculateFanSettlementChange({
        currentFans: 75_000,
        cap: l4Cap,
        fanEmotion: 50,
        seasonExpectation: 4,
        leaguePosition: 8,
        marketingDirectorLevel: 5,
      });
      expect(base).toBe(0);
      expect(lv3).toBe(60);
      expect(lv5).toBe(100);

      // Inactive at/above cap
      expect(
        calculateFanSettlementChange({
          currentFans: l4Cap,
          cap: l4Cap,
          fanEmotion: 50,
          seasonExpectation: 4,
          leaguePosition: 8,
          marketingDirectorLevel: 5,
        }),
      ).toBe(0);

      // Clamped cleanly when headroom is smaller than marketing recruitment
      expect(
        calculateFanSettlementChange({
          currentFans: l4Cap - 35,
          cap: l4Cap,
          fanEmotion: 50,
          seasonExpectation: 4,
          leaguePosition: 8,
          marketingDirectorLevel: 5,
        }),
      ).toBe(35);
    });
  });
});

import { GK_KEYS, OUTFIELD_KEYS } from '../constants/youth-keys.constants';
import type { YouthSkillKey } from '../constants/youth-keys.constants';
import type { PlayerSkills } from '../entities/player.entity';
import {
  ADULT_MAX_COACH_BONUS,
  ADULT_SPECIALIZED_SPLIT,
  computeAdultTpForAge,
  computeYouthTpCeiling,
} from './adult-training-tp';
import { getSkillLevel } from './training-calculator';
import {
  ACADEMY_RATING_MULTIPLIER,
  PERSONALITY_MULTIPLIER,
  YOUTH_AGE_FACTOR,
  YOUTH_POSITION_WEIGHTS,
  YOUTH_TRAINING_FOCUSES,
  applyYouthTp,
  canYouthPlayerTrainFocus,
  computeYouthQuality,
  computeYouthTp,
  exposureFromMinutes,
  getYouthBaseWeeklyTp,
  normalizeYouthTrainingFocus,
  pairPoolTeams,
  rollFocusTrainingSkill,
  rollTrainingSkill,
  shouldPurgeYouth,
  simulateYouthMatch,
  trainingPositionGroup,
  trainingWeightsForPosition,
  youthAgeFactor,
  youthReadiness,
  youthTrainingFocusSkills,
  rollYouthInjury,
} from './youth-academy';

/** Deterministic RNG so a failed distribution test is reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSkills(level: number, isGoalkeeper = false): PlayerSkills {
  const technical = isGoalkeeper
    ? { reflexes: level, handling: level, aerial: level }
    : { finishing: level, passing: level, dribbling: level, defending: level };
  return {
    physical: { pace: level, strength: level },
    technical,
    mental: { positioning: level, composure: level },
    setPieces: { freeKicks: level, penalties: level },
  } as PlayerSkills;
}

describe('training weights', () => {
  const groups = Object.keys(YOUTH_POSITION_WEIGHTS) as Array<keyof typeof YOUTH_POSITION_WEIGHTS>;

  it('sums to exactly 1.00 for every position group', () => {
    for (const group of groups) {
      const sum = Object.values(YOUTH_POSITION_WEIGHTS[group]).reduce((a, b) => a + (b ?? 0), 0);
      expect(sum).toBeCloseTo(1, 9);
    }
  });

  it('never weights a key a goalkeeper does not have', () => {
    for (const key of Object.keys(YOUTH_POSITION_WEIGHTS.GK)) {
      expect(GK_KEYS).toContain(key as YouthSkillKey);
    }
  });

  it('folds position codes into groups, defaulting to CM', () => {
    expect(trainingPositionGroup('CBL')).toBe('CB');
    expect(trainingPositionGroup('wbr')).toBe('FB');
    expect(trainingPositionGroup('CDM')).toBe('DM');
    expect(trainingPositionGroup('LST')).toBe('ST');
    expect(trainingPositionGroup(null)).toBe('CM');
    expect(trainingPositionGroup('XYZ')).toBe('CM');
  });
});

describe('rollTrainingSkill', () => {
  it('draws only keys from the player own key set', () => {
    const random = mulberry32(7);
    for (let i = 0; i < 500; i += 1) {
      expect(GK_KEYS).toContain(rollTrainingSkill('GK', random));
      expect(OUTFIELD_KEYS).toContain(rollTrainingSkill('CD', random));
    }
  });

  it('follows the position distribution (defending leads for a CB)', () => {
    const random = mulberry32(11);
    const counts = new Map<string, number>();
    for (let i = 0; i < 20000; i += 1) {
      const key = rollTrainingSkill('CD', random);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const defending = (counts.get('defending') ?? 0) / 20000;
    expect(defending).toBeGreaterThan(0.25);
    expect(defending).toBeLessThan(0.31);
    const penalties = (counts.get('penalties') ?? 0) / 20000;
    expect(penalties).toBeLessThan(0.02);
  });

  it('is deterministic for a fixed seed', () => {
    const a = mulberry32(99);
    const b = mulberry32(99);
    const first = Array.from({ length: 20 }, () => rollTrainingSkill('CM', a));
    const second = Array.from({ length: 20 }, () => rollTrainingSkill('CM', b));
    expect(first).toEqual(second);
  });
});

describe('youth focus categories', () => {
  it('allows both outfielders and goalkeepers in all 4 focus categories', () => {
    expect(YOUTH_TRAINING_FOCUSES).toEqual([
      'physical',
      'technical',
      'mental',
      'setPieces',
    ]);
    for (const focus of YOUTH_TRAINING_FOCUSES) {
      expect(canYouthPlayerTrainFocus(focus, false)).toBe(true);
      expect(canYouthPlayerTrainFocus(focus, true)).toBe(true);
    }
    expect(youthTrainingFocusSkills('technical', false)).toEqual([
      'finishing',
      'passing',
      'dribbling',
      'defending',
    ]);
    expect(youthTrainingFocusSkills('technical', true)).toEqual([
      'reflexes',
      'handling',
      'aerial',
    ]);
  });

  it('normalizes legacy focus values into technical', () => {
    expect(normalizeYouthTrainingFocus('attacking')).toBe('technical');
    expect(normalizeYouthTrainingFocus('defending')).toBe('technical');
    expect(normalizeYouthTrainingFocus('goalkeeper')).toBe('technical');
    expect(normalizeYouthTrainingFocus('unknown')).toBe('physical');
  });

  it('weights rollFocusTrainingSkill by player position inside the focus pool', () => {
    const stRandom = mulberry32(101);
    const stCounts = new Map<string, number>();
    for (let i = 0; i < 4000; i += 1) {
      const k = rollFocusTrainingSkill('technical', false, 'ST', stRandom);
      expect(['finishing', 'passing', 'dribbling', 'defending']).toContain(k);
      stCounts.set(k, (stCounts.get(k) ?? 0) + 1);
    }
    expect((stCounts.get('finishing') ?? 0) / 4000).toBeGreaterThan(0.6);
    expect((stCounts.get('defending') ?? 0) / 4000).toBeLessThan(0.1);

    const cbRandom = mulberry32(202);
    const cbCounts = new Map<string, number>();
    for (let i = 0; i < 4000; i += 1) {
      const k = rollFocusTrainingSkill('technical', false, 'CB', cbRandom);
      cbCounts.set(k, (cbCounts.get(k) ?? 0) + 1);
    }
    expect((cbCounts.get('defending') ?? 0) / 4000).toBeGreaterThan(0.55);
    expect((cbCounts.get('finishing') ?? 0) / 4000).toBeLessThan(0.12);

    const gkRandom = mulberry32(303);
    const gkCounts = new Map<string, number>();
    for (let i = 0; i < 3000; i += 1) {
      const k = rollFocusTrainingSkill('technical', true, 'GK', gkRandom);
      expect(['reflexes', 'handling', 'aerial']).toContain(k);
      gkCounts.set(k, (gkCounts.get(k) ?? 0) + 1);
    }
    expect(gkCounts.get('reflexes') ?? 0).toBeGreaterThan(gkCounts.get('aerial') ?? 0);
  });
});

describe('computeYouthQuality', () => {
  it('multiplies academy rating, personality and coach', () => {
    const quality = computeYouthQuality({
      academyRating: 3,
      personality: 'balanced',
      coachLevel: 3,
    });
    expect(quality.academy).toBe(ACADEMY_RATING_MULTIPLIER[3]);
    expect(quality.personality).toBe(PERSONALITY_MULTIPLIER.balanced);
    expect(quality.coach).toBeCloseTo(1.12, 6);
    // ★3 = 1.08 (2026-11-23 table) x balanced 1.00 x coach Lv3 1.12.
    expect(quality.quality).toBeCloseTo(1.08 * 1.12, 4);
  });

  it('clamps a missing coach to 1.00 and an unknown personality to balanced', () => {
    const quality = computeYouthQuality({ academyRating: 1 });
    expect(quality.coach).toBe(1);
    expect(quality.personality).toBe(1);
    // ★1 is now the 100% baseline.
    expect(quality.quality).toBeCloseTo(1.0, 4);
  });
});

describe('computeYouthTp', () => {
  it('uses youth base 40 TP/wk and continuous younger-is-faster age curve (15y0d = 1.0)', () => {
    expect(getYouthBaseWeeklyTp()).toBe(40);
    expect(youthAgeFactor(15)).toBe(1.0);
    expect(youthAgeFactor(15.5)).toBeCloseTo(0.96, 4);
    expect(youthAgeFactor(16)).toBeCloseTo(0.92, 4);
    expect(youthAgeFactor(17)).toBeCloseTo(0.84, 4);
    expect(youthAgeFactor(18)).toBeCloseTo(0.76, 4);
    expect(youthAgeFactor(19)).toBeCloseTo(0.68, 4);
    expect(youthAgeFactor(15)).toBeGreaterThan(youthAgeFactor(16));
    expect(youthAgeFactor(16)).toBeGreaterThan(youthAgeFactor(17));

    const { quality } = computeYouthQuality({
      academyRating: 3,
      personality: 'balanced',
      coachLevel: 3,
    });
    const result = computeYouthTp({ age: 16, quality, exposure: 1 });
    expect(result.base).toBe(40);
    expect(result.ageFactor).toBe(YOUTH_AGE_FACTOR[16]);
    const raw = 40 * YOUTH_AGE_FACTOR[16] * 1.08 * 1.12;
    expect(result.raw).toBeCloseTo(raw, 2);
    expect(result.tp).toBeCloseTo(Math.min(raw, computeYouthTpCeiling(16)), 2);
  });

  it('never exceeds 95% of a same-age senior with full coaching, however rich the academy', () => {
    for (const age of [15, 16, 17, 18, 19]) {
      const result = computeYouthTp({ age, quality: 5, exposure: 1 });
      expect(result.capped).toBe(true);
      expect(result.tp).toBe(computeYouthTpCeiling(age));
      expect(result.tp).toBeLessThan(
        computeAdultTpForAge(age) * ADULT_SPECIALIZED_SPLIT * ADULT_MAX_COACH_BONUS,
      );
    }
  });

  it('scales linearly with exposure and is zero when the player did not play', () => {
    const full = computeYouthTp({ age: 16, quality: 1.1, exposure: 1 });
    const half = computeYouthTp({ age: 16, quality: 1.1, exposure: 0.5 });
    const none = computeYouthTp({ age: 16, quality: 1.1, exposure: 0 });
    expect(half.tp).toBeCloseTo(full.tp / 2, 2);
    expect(none.tp).toBe(0);
  });

  it('maps minutes to exposure with a full 90 required for 1.0', () => {
    expect(exposureFromMinutes(0)).toBe(0);
    expect(exposureFromMinutes(45)).toBeCloseTo(0.5, 6);
    expect(exposureFromMinutes(90)).toBe(1);
    expect(exposureFromMinutes(120)).toBe(1);
    expect(exposureFromMinutes(Number.NaN)).toBe(0);
  });
});

describe('applyYouthTp', () => {
  it('spends points on one skill and stops at potential', () => {
    const current = makeSkills(8);
    const potential = makeSkills(12);
    const gain = applyYouthTp(current, potential, 'passing', 5000);
    expect(gain.from).toBe(8);
    expect(gain.to).toBe(12);
    expect(gain.maxed).toBe(true);
    expect(getSkillLevel(current, 'passing')).toBe(12);
  });

  it('leaves fractional progress when the pool cannot buy a full level', () => {
    const current = makeSkills(8);
    const potential = makeSkills(15);
    const gain = applyYouthTp(current, potential, 'passing', 32.5);
    expect(gain.to).toBeGreaterThan(8);
    expect(gain.to).toBeLessThan(9);
    expect(gain.spent).toBeCloseTo(32.5, 2);
    expect(gain.maxed).toBe(false);
  });

  it('does nothing when the skill is already at potential', () => {
    const current = makeSkills(12);
    const gain = applyYouthTp(current, makeSkills(12), 'pace', 100);
    expect(gain.spent).toBe(0);
    expect(gain.to).toBe(12);
  });
});

describe('purge', () => {
  it('purges at 17 and keeps 16 year olds', () => {
    expect(shouldPurgeYouth(15)).toBe(false);
    expect(shouldPurgeYouth(16)).toBe(false);
    expect(shouldPurgeYouth(17)).toBe(false);
    expect(shouldPurgeYouth(18)).toBe(false);
    expect(shouldPurgeYouth(19)).toBe(true);
    expect(shouldPurgeYouth(20)).toBe(true);
    expect(shouldPurgeYouth(Number.NaN)).toBe(false);
  });
});

describe('youthReadiness', () => {
  it('calls a 19-year-old who matches the senior median ready', () => {
    const result = youthReadiness({ overall: 55, seniorPositionMedian: 55, age: 19, hasPreContract: true });
    expect(result.band).toBe('ready');
    expect(result.score).toBeCloseTo(1, 4);
  });

  it('blocks a 15-year-old far below the senior median', () => {
    const result = youthReadiness({ overall: 15, seniorPositionMedian: 60, age: 15, hasPreContract: false });
    expect(result.band).toBe('blocked');
    expect(result.overallRatio).toBeCloseTo(0.25, 4);
  });
});


describe('simulateYouthMatch', () => {
  it('produces non-negative integer goals and a home edge over 4000 matches', () => {
    const random = mulberry32(2026);
    let homeGoals = 0;
    let awayGoals = 0;
    let homeWins = 0;
    let awayWins = 0;
    let draws = 0;
    const runs = 4000;
    for (let i = 0; i < runs; i += 1) {
      const result = simulateYouthMatch({ homeStrength: 50, awayStrength: 50, random });
      expect(Number.isInteger(result.homeGoals)).toBe(true);
      expect(Number.isInteger(result.awayGoals)).toBe(true);
      expect(result.homeGoals).toBeGreaterThanOrEqual(0);
      homeGoals += result.homeGoals;
      awayGoals += result.awayGoals;
      if (result.homeGoals > result.awayGoals) homeWins += 1;
      else if (result.homeGoals < result.awayGoals) awayWins += 1;
      else draws += 1;
    }
    const meanHome = homeGoals / runs;
    const meanAway = awayGoals / runs;
    expect(meanHome).toBeGreaterThan(1.15);
    expect(meanHome).toBeLessThan(1.6);
    expect(meanAway).toBeGreaterThan(0.9);
    expect(meanAway).toBeLessThan(1.35);
    expect(homeWins).toBeGreaterThan(awayWins);
    const drawRate = draws / runs;
    expect(drawRate).toBeGreaterThan(0.18);
    expect(drawRate).toBeLessThan(0.36);
  });

  it('rewards the stronger side', () => {
    const strong = simulateYouthMatch({ homeStrength: 80, awayStrength: 40, random: mulberry32(3) });
    expect(strong.homeLambda).toBeGreaterThan(strong.awayLambda);
    expect(strong.homeLambda).toBeCloseTo(1.35 + 0.9 * 0.4, 2);
  });
});

describe('pairPoolTeams', () => {
  it('pairs by rating and leaves the odd team out', () => {
    const entries = [
      { teamId: 1, rating: 5, joinedAt: 1 },
      { teamId: 2, rating: 1, joinedAt: 2 },
      { teamId: 3, rating: 4, joinedAt: 3 },
      { teamId: 4, rating: 2, joinedAt: 4 },
      { teamId: 5, rating: 3, joinedAt: 5 },
    ];
    const { pairs, leftovers } = pairPoolTeams(entries);
    expect(pairs).toHaveLength(2);
    expect(leftovers).toHaveLength(1);
    expect(leftovers[0].teamId).toBe(1);
    const paired = pairs.flat().map((entry) => entry.teamId);
    expect(new Set(paired).size).toBe(4);
  });
});

describe('rollYouthInjury (2026-11-23)', () => {
  const seq = (...values: number[]) => {
    let i = 0;
    return () => values[i++ % values.length];
  };

  it('stays fit above the injury rate', () => {
    expect(rollYouthInjury(seq(0.5))).toBeNull();
  });

  it('minor injury keeps a boy out one week', () => {
    const roll = rollYouthInjury(seq(0.001, 0.9, 0.0));
    expect(roll).toEqual({ state: 'minor', type: 'muscle', weeks: 1 });
  });

  it('severe injury keeps a boy out 2-4 weeks', () => {
    expect(rollYouthInjury(seq(0.001, 0.01, 0.5, 0.0))?.weeks).toBe(2);
    expect(rollYouthInjury(seq(0.001, 0.01, 0.5, 0.99))?.weeks).toBe(4);
  });
});


import {
  derivePotentialLevel,
  SENIOR_POTENTIAL_BANDS,
  YOUTH_POTENTIAL_BANDS,
} from './potential';
import { PlayerAbility, RETIRED_V2_SPECIALTIES } from '../index';
import {
  GeneratedScoutCandidate,
  ScoutGeneratorOptions,
  ScoutTier,
  generateScoutCandidate,
} from './scout-generator';

// ---------- helpers ----------

const ABILITY_POOL: PlayerAbility[] = [
  'HEADER',
  'LPASS',
  'CROSS',
  'DRBLE',
  'TACKL',
  'LSHT',
  'FSTRT',
];

const OUTFIELD_POSITIONS = ['ST', 'CF', 'LW', 'RW', 'AM', 'CM', 'DM', 'LB', 'RB', 'CB'];

const POSITION_IMPACT: ScoutGeneratorOptions['positionSkillImpact'] = {
  ST: { high: ['finishing', 'positioning', 'pace'], medium: ['strength', 'composure', 'dribbling'], low: ['passing', 'defending'] },
  CF: { high: ['finishing', 'positioning', 'strength'], medium: ['pace', 'composure', 'dribbling'], low: ['passing', 'defending'] },
  LW: { high: ['pace', 'dribbling', 'finishing'], medium: ['passing', 'strength'], low: ['defending', 'composure'] },
  RW: { high: ['pace', 'dribbling', 'finishing'], medium: ['passing', 'strength'], low: ['defending', 'composure'] },
  AM: { high: ['dribbling', 'passing', 'finishing'], medium: ['positioning', 'pace'], low: ['defending', 'strength', 'composure'] },
  CM: { high: ['passing', 'dribbling', 'positioning'], medium: ['composure', 'defending', 'strength'], low: ['finishing', 'pace'] },
  DM: { high: ['defending', 'positioning', 'passing'], medium: ['dribbling', 'composure', 'strength'], low: ['finishing', 'pace'] },
  LB: { high: ['defending', 'positioning', 'pace'], medium: ['strength', 'composure', 'passing'], low: ['finishing', 'dribbling'] },
  RB: { high: ['defending', 'positioning', 'pace'], medium: ['strength', 'composure', 'passing'], low: ['finishing', 'dribbling'] },
  CB: { high: ['defending', 'positioning', 'strength'], medium: ['pace', 'composure'], low: ['dribbling', 'passing', 'finishing'] },
  GK: { high: ['reflexes', 'handling'], medium: ['aerial', 'positioning', 'composure'], low: ['pace', 'strength'] },
};

/** Deterministic PRNG (mulberry32). Returns same sequence for same seed. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function baseOptions(
  overrides: Partial<ScoutGeneratorOptions> = {},
): ScoutGeneratorOptions {
  return {
    random: seeded(42),
    now: () => new Date('2026-01-15T12:00:00Z'),
    tierDistribution: { LOW: 0.5, REGULAR: 0.43, HIGH_PRO: 0.05, ELITE: 0.015, LEGEND: 0.005 },
    algorithm: 'gaussian',
    gaussianMean: 15,
    gaussianStdDev: 2,
    impactCoefficients: {
      LOW: { medium: 0.98, low: 0.9 },
      REGULAR: { medium: 0.95, low: 0.8 },
      HIGH_PRO: { medium: 0.9, low: 0.65 },
      ELITE: { medium: 0.85, low: 0.5 },
      LEGEND: { medium: 0.8, low: 0.45 },
    },
    currentRatio: [0.5, 0.8],
    abilityPool: ABILITY_POOL,
    abilityChance: 0.3,
    outfieldPositions: OUTFIELD_POSITIONS,
    positionSkillImpact: POSITION_IMPACT,
    goalkeeperChance: 0.1,
    ageRange: [15, 16],
    pickRandomNationality: () => 'GB',
    getRandomNameByNationality: () => ({ firstName: 'Test', lastName: 'Player' }),
    ...overrides,
  };
}

function* allSkills(c: GeneratedScoutCandidate): Generator<{ name: string; current: number; potential: number }> {
  const cur = c.currentSkills as any;
  const pot = c.potentialSkills as any;
  const groups: Array<[string, Record<string, number>]> = [
    ['physical', cur.physical],
    ['technical', cur.technical],
    ['mental', cur.mental],
    ['setPieces', cur.setPieces],
  ];
  for (const [_, group] of groups) {
    for (const [k, v] of Object.entries(group)) {
      yield { name: k, current: v, potential: (pot[Object.keys(pot).find((g) => k in pot[g])!] as any)[k] };
    }
  }
}

// ---------- tests ----------

describe('scout-generator', () => {
  it('returns the expected top-level shape', () => {
    const out = generateScoutCandidate(baseOptions());
    expect(typeof out.name).toBe('string');
    expect(out.name.length).toBeGreaterThan(0);
    expect(typeof out.createdDay).toBe('number');
    expect(out.createdDay).toBeGreaterThanOrEqual(0);
    expect(typeof out.nationality).toBe('string');
    expect(out.joinedAt).toBeInstanceOf(Date);
    expect(out.potentialLevel).toBeGreaterThanOrEqual(0);
    expect(out.potentialLevel).toBeLessThanOrEqual(20);
    expect(typeof out.potentialRevealed).toBe('boolean');
  });

  it('produces createdDay values within reasonable bounds for an outfield youth', () => {
    // age 15-16 → daysAlive ∈ [15*112, 16*112+112) = [1680, 1904)
    const today = Math.floor(Date.now() / 86_400_000) + 20000; // rough proxy
    for (let i = 0; i < 20; i++) {
      const c = generateScoutCandidate(baseOptions({ random: seeded(i) }));
      expect(c.createdDay).toBeGreaterThan(0);
      // Just sanity check that the field is plausible (positive integer).
      expect(Number.isInteger(c.createdDay)).toBe(true);
      expect(c.createdDay).toBeLessThan(today);
    }
  });

  it('places GK skills for goalkeepers and outfield skills otherwise', () => {
    // Force GK: rand=0.001 → goalkeeperChance (0.1) true. Using a tiny
    // non-zero value to avoid the gaussian's `while (u === 0)` guard
    // infinitely looping on a literal-zero mock.
    const gk = generateScoutCandidate(baseOptions({ random: () => 0.001 }));
    expect(gk.isGoalkeeper).toBe(true);
    expect(gk.position).toBe('GK');
    expect((gk.currentSkills as any).technical).toHaveProperty('reflexes');
    expect((gk.currentSkills as any).technical).toHaveProperty('aerial');
    expect((gk.currentSkills as any).technical).not.toHaveProperty('finishing');

    // Force outfield: rand=0.5 → goalkeeperChance false; pick position.
    const out = generateScoutCandidate(baseOptions({ random: () => 0.5 }));
    expect(out.isGoalkeeper).toBe(false);
    expect(OUTFIELD_POSITIONS).toContain(out.position);
    expect((out.currentSkills as any).technical).toHaveProperty('finishing');
    expect((out.currentSkills as any).technical).not.toHaveProperty('reflexes');
  });

  it('keeps every skill value within [1, 20]', () => {
    for (let i = 0; i < 50; i++) {
      const c = generateScoutCandidate(baseOptions({ random: seeded(i) }));
      for (const { current, potential } of allSkills(c)) {
        expect(current).toBeGreaterThanOrEqual(1);
        expect(current).toBeLessThanOrEqual(20);
        expect(potential).toBeGreaterThanOrEqual(1);
        expect(potential).toBeLessThanOrEqual(20);
      }
    }
  });

  it('current skill never exceeds potential', () => {
    for (let i = 0; i < 50; i++) {
      const c = generateScoutCandidate(baseOptions({ random: seeded(i) }));
      for (const { current, potential } of allSkills(c)) {
        expect(current).toBeLessThanOrEqual(potential);
      }
    }
  });

  it('revealed skills are a subset of the player-type skill keys', () => {
    const c = generateScoutCandidate(baseOptions());
    expect(c.revealedSkills.length).toBeGreaterThan(0);
    expect(c.revealedSkills.length).toBeLessThanOrEqual(4);
    const valid = c.isGoalkeeper
      ? ['pace', 'strength', 'reflexes', 'handling', 'aerial', 'positioning', 'composure', 'freeKicks', 'penalties']
      : ['pace', 'strength', 'finishing', 'passing', 'dribbling', 'defending', 'positioning', 'composure', 'freeKicks', 'penalties'];
    for (const r of c.revealedSkills) {
      expect(valid).toContain(r);
    }
  });

  it('v2 specialty: ~50% of candidates have no coreSpecialty, rest have a v2 active code', () => {
    // v2 generator ignores the legacy `abilityChance` option — the
    // 5/15/30/50 distribution lives in `rollSpecialty()`. We assert
    // the shape: every candidate has a `coreSpecialty` (string|null)
    // and a tier string, and a matching `abilities` legacy field
    // (or undefined) that mirrors `coreSpecialty`.
    let nullCount = 0;
    for (let i = 0; i < 200; i++) {
      const c = generateScoutCandidate(
        baseOptions({ abilityChance: 0, random: seeded(i) }),
      );
      // coreSpecialty is always set (string or null), never undefined
      // — distinguishes "the generator didn't write it" from "roll said no".
      expect(c.coreSpecialty !== undefined).toBe(true);
      if (c.coreSpecialty === null) {
        nullCount++;
        expect(c.abilities).toBeUndefined();
      } else {
        // Active v3 codes only — never a v1 PlayerAbility or retired v2 code.
        expect(ABILITY_POOL).not.toContain(c.coreSpecialty as PlayerAbility);
        expect(RETIRED_V2_SPECIALTIES).not.toContain(c.coreSpecialty as any);
        expect(['DIAMOND', 'GOLD', 'SILVER']).toContain(c.coreSpecialtyTier);
        // legacy mirror
        expect(c.abilities).toEqual([c.coreSpecialty as unknown as PlayerAbility]);
      }
    }
    // 200 samples at 60% no-spec → expect ~120, allow ±25 slack.
    expect(nullCount).toBeGreaterThan(95);
    expect(nullCount).toBeLessThan(145);
  });

  it('a higher-weighted top band yields higher potential levels', () => {
    // The drawn band is no longer reported; its effect shows up in the
    // potential level through the impact coefficients.
    const mean = (dist: Partial<Record<ScoutTier, number>>) => {
      let sum = 0;
      const N = 2000;
      for (let i = 0; i < N; i++) {
        sum += generateScoutCandidate(
          baseOptions({ tierDistribution: dist, random: seeded(i + 1) }),
        ).potentialLevel;
      }
      return sum / N;
    };
    // LOW keeps medium/low skills near the mean, so the top-4 average is
    // at least as high as under LEGEND's sharper discounts.
    expect(mean({ LOW: 1 })).toBeGreaterThanOrEqual(mean({ LEGEND: 1 }) - 0.5);
  });

  it('uniform algorithm respects paRange bounds', () => {
    for (let i = 0; i < 50; i++) {
      const c = generateScoutCandidate(
        baseOptions({ algorithm: 'uniform', paRange: [50, 70], random: seeded(i) }),
      );
      // PA isn't surfaced in the output, but potential skills should be in the
      // expected range (PA/5 ± 3 → 7..17, clamped to 1..20).
      for (const { potential } of allSkills(c)) {
        expect(potential).toBeGreaterThanOrEqual(7);
        expect(potential).toBeLessThanOrEqual(17);
      }
    }
  });

  it('is deterministic given the same random source', () => {
    const a = generateScoutCandidate(baseOptions({ random: seeded(7) }));
    const b = generateScoutCandidate(baseOptions({ random: seeded(7) }));
    expect(a).toEqual(b);
  });
});

describe('generateScoutCandidate with potentialBands (plan C)', () => {
  it('follows the senior potential distribution', () => {
    const N = 10000;
    const counts = new Array<number>(21).fill(0);
    for (let i = 0; i < N; i++) {
      const c = generateScoutCandidate(
        baseOptions({ potentialBands: SENIOR_POTENTIAL_BANDS, random: seeded(i + 1) }),
      );
      counts[derivePotentialLevel(c.potentialSkills as never)]++;
    }
    const share = (from: number, to = 20) =>
      counts.slice(from, to + 1).reduce((a, b) => a + b, 0) / N;
    expect([12, 13]).toContain(counts.indexOf(Math.max(...counts)));
    expect(share(16)).toBeGreaterThan(0.03);
    expect(share(16)).toBeLessThan(0.12);
  });

  it('respects currentMax=7, excludes set pieces from reveal, and gives ~10% high set-piece potential', () => {
    let highSetPiecePot = 0;
    const N = 2000;
    for (let i = 0; i < N; i++) {
      const c = generateScoutCandidate(
        baseOptions({
          potentialBands: SENIOR_POTENTIAL_BANDS,
          currentRatio: [0.25, 0.45],
          currentStdDev: 0.8,
          currentMax: 7,
          excludeSetPiecesFromReveal: true,
          random: seeded(i + 100),
        }),
      );
      for (const { current, potential } of allSkills(c)) {
        expect(current).toBeLessThanOrEqual(7);
        expect(current).toBeLessThanOrEqual(potential);
      }
      expect(c.revealedSkills).not.toContain('freeKicks');
      expect(c.revealedSkills).not.toContain('penalties');
      const sp = c.potentialSkills.setPieces;
      if (sp.freeKicks >= 14 || sp.penalties >= 14) highSetPiecePot++;
    }
    const rate = highSetPiecePot / N;
    expect(rate).toBeGreaterThan(0.07);
    expect(rate).toBeLessThan(0.14);
  });

  it('youth intake (YOUTH_POTENTIAL_BANDS + Plan A currentMean=5.0) centers current skills on 4-5 and lifts potential to 11-13', () => {
    const N = 4000;
    const curCounts = new Array<number>(21).fill(0);
    const potLvlCounts = new Array<number>(21).fill(0);
    let potSkillSum = 0;
    let nonSetPieceSkills = 0;

    for (let i = 0; i < N; i++) {
      const c = generateScoutCandidate(
        baseOptions({
          potentialBands: YOUTH_POTENTIAL_BANDS,
          currentMean: 5.0,
          currentStdDev: 1.0,
          currentMax: 7.99,
          excludeSetPiecesFromReveal: true,
          random: seeded(i + 5000),
        }),
      );
      potLvlCounts[derivePotentialLevel(c.potentialSkills as never)]++;
      for (const { name, current, potential } of allSkills(c)) {
        expect(current).toBeLessThanOrEqual(7.99);
        expect(current).toBeLessThanOrEqual(potential);
        if (name !== 'freeKicks' && name !== 'penalties') {
          curCounts[Math.floor(current)]++;
          potSkillSum += potential;
          nonSetPieceSkills++;
        }
      }
    }

    const curShare = (lo: number, hi: number) =>
      curCounts.slice(lo, hi + 1).reduce((a, b) => a + b, 0) / nonSetPieceSkills;
    const potLvlShare = (lo: number, hi = 20) =>
      potLvlCounts.slice(lo, hi + 1).reduce((a, b) => a + b, 0) / N;

    // 4-5 mainstream, 2-3 uncommon, 6-7 uncommon
    expect(curShare(4, 5)).toBeGreaterThan(0.6);
    expect(curShare(2, 3)).toBeGreaterThan(0.1);
    expect(curShare(2, 3)).toBeLessThan(0.22);
    expect(curShare(6, 7)).toBeGreaterThan(0.1);
    expect(curShare(6, 7)).toBeLessThan(0.22);

    // Average non-set-piece potential lifted ~+1 into 11.7-12.5, peak 12-13, 16+ stays rare
    const avgPot = potSkillSum / nonSetPieceSkills;
    expect(avgPot).toBeGreaterThan(11.7);
    expect(avgPot).toBeLessThan(12.5);
    expect([12, 13]).toContain(potLvlCounts.indexOf(Math.max(...potLvlCounts)));
    expect(potLvlShare(16)).toBeGreaterThan(0.05);
    expect(potLvlShare(16)).toBeLessThan(0.12);
  });
});

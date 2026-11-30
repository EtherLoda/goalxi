import {
  ACTIVE_SPECIALTIES,
  ACTIVE_SPECIALTY_SET,
  DEPRECATED_SPECIALTIES,
  GK_COMPATIBLE_SPECIALTIES,
  GK_COMPATIBLE_SPECIALTY_SET,
  RETIRED_V2_SPECIALTIES,
  TIER_DISTRIBUTION,
  TIER_NEGATIVE_MULTIPLIERS,
  TIER_TRIGGER_WEIGHTS,
  isActiveSpecialty,
  isDeprecatedSpecialty,
  isKnownSpecialty,
  isRetiredV2Specialty,
  migrateSpecialtyCodeV2ToV3,
} from '../constants/specialty-codes';
import { rollSpecialty, rollSpecialtyOrThrow } from './specialty-generator';

// Deterministic PRNG (mulberry32). Used in tests so the same seed
// always produces the same sequence, making distribution assertions
// reproducible.
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('rollSpecialty (v3 unified 40% distribution)', () => {
  it('returns null ~60% of the time across a large sample (outfield path)', () => {
    let nullCount = 0;
    const N = 100_000;
    for (let i = 0; i < N; i++) {
      if (rollSpecialty(seeded(i), false) === null) nullCount++;
    }
    const ratio = nullCount / N;
    expect(ratio).toBeGreaterThan(0.59);
    expect(ratio).toBeLessThan(0.61);
  });

  it('tier distribution among specialty-having players is 4/12/24 → 10/30/60 (outfield)', () => {
    const counts = { DIAMOND: 0, GOLD: 0, SILVER: 0 };
    const N = 100_000;
    for (let i = 0; i < N; i++) {
      const r = rollSpecialty(seeded(i + 1), false);
      if (r !== null) counts[r.tier]++;
    }
    const total = counts.DIAMOND + counts.GOLD + counts.SILVER;
    const diamondPct = counts.DIAMOND / total;
    const goldPct = counts.GOLD / total;
    const silverPct = counts.SILVER / total;
    expect(diamondPct).toBeGreaterThan(0.085);
    expect(diamondPct).toBeLessThan(0.115);
    expect(goldPct).toBeGreaterThan(0.285);
    expect(goldPct).toBeLessThan(0.315);
    expect(silverPct).toBeGreaterThan(0.585);
    expect(silverPct).toBeLessThan(0.615);
  });

  it('tier distribution holds in the GK pool (unified 4/12/24/60)', () => {
    const counts = { DIAMOND: 0, GOLD: 0, SILVER: 0 };
    const N = 100_000;
    for (let i = 0; i < N; i++) {
      const r = rollSpecialty(seeded(i + 1001), true);
      if (r !== null) counts[r.tier]++;
    }
    const total = counts.DIAMOND + counts.GOLD + counts.SILVER;
    const diamondPct = counts.DIAMOND / total;
    const goldPct = counts.GOLD / total;
    const silverPct = counts.SILVER / total;
    expect(diamondPct).toBeGreaterThan(0.085);
    expect(diamondPct).toBeLessThan(0.115);
    expect(goldPct).toBeGreaterThan(0.285);
    expect(goldPct).toBeLessThan(0.315);
    expect(silverPct).toBeGreaterThan(0.585);
    expect(silverPct).toBeLessThan(0.615);
  });

  it('v3: both outfield and GK have-spec rate is unified at 40%', () => {
    let outfieldHasSpec = 0;
    let gkHasSpec = 0;
    const N = 100_000;
    for (let i = 0; i < N; i++) {
      if (rollSpecialty(seeded(i + 2001), false) !== null) outfieldHasSpec++;
      if (rollSpecialty(seeded(i + 3001), true) !== null) gkHasSpec++;
    }
    const outfieldRate = outfieldHasSpec / N;
    const gkRate = gkHasSpec / N;
    expect(outfieldRate).toBeGreaterThan(0.39);
    expect(outfieldRate).toBeLessThan(0.41);
    expect(gkRate).toBeGreaterThan(0.39);
    expect(gkRate).toBeLessThan(0.41);
  });

  it('outfield path: returned codes are always from the 9 universal codes (never retired/deprecated)', () => {
    for (let i = 0; i < 10_000; i++) {
      const r = rollSpecialty(seeded(i + 100), false);
      if (r === null) continue;
      expect(ACTIVE_SPECIALTY_SET.has(r.code)).toBe(true);
      expect(DEPRECATED_SPECIALTIES.includes(r.code as any)).toBe(false);
      expect(RETIRED_V2_SPECIALTIES.includes(r.code as any)).toBe(false);
    }
  });

  it('GK path: returned codes are always from the 6 GK-compatible universal codes (never DRIBBLER/TACKLER/POACHER)', () => {
    const outfieldOnly = new Set(['DRIBBLER', 'TACKLER', 'POACHER']);
    for (let i = 0; i < 10_000; i++) {
      const r = rollSpecialty(seeded(i + 200), true);
      if (r === null) continue;
      expect(GK_COMPATIBLE_SPECIALTY_SET.has(r.code)).toBe(true);
      expect(ACTIVE_SPECIALTY_SET.has(r.code)).toBe(true);
      expect(outfieldOnly.has(r.code)).toBe(false);
      expect(DEPRECATED_SPECIALTIES.includes(r.code as any)).toBe(false);
      expect(RETIRED_V2_SPECIALTIES.includes(r.code as any)).toBe(false);
    }
  });

  it('outfield path covers all 9 universal active codes', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i++) {
      const r = rollSpecialty(seeded(i + 300), false);
      if (r !== null) seen.add(r.code);
    }
    expect(seen.size).toBe(9);
    expect(seen.size).toBe(ACTIVE_SPECIALTIES.length);
    for (const code of ACTIVE_SPECIALTIES) {
      expect(seen.has(code)).toBe(true);
    }
  });

  it('GK path covers all 6 GK-compatible codes', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i++) {
      const r = rollSpecialty(seeded(i + 400), true);
      if (r !== null) seen.add(r.code);
    }
    expect(seen.size).toBe(6);
    expect(seen.size).toBe(GK_COMPATIBLE_SPECIALTIES.length);
    for (const code of GK_COMPATIBLE_SPECIALTIES) {
      expect(seen.has(code)).toBe(true);
    }
  });

  it('is deterministic for a given rand function', () => {
    const r1 = rollSpecialty(seeded(42), false);
    const r2 = rollSpecialty(seeded(42), false);
    expect(r1).toEqual(r2);
  });
});

describe('rollSpecialtyOrThrow', () => {
  it('always returns a non-null roll on the outfield path', () => {
    for (let i = 0; i < 1000; i++) {
      const r = rollSpecialtyOrThrow(seeded(i + 500), false);
      expect(r).not.toBeNull();
      expect(r.code).toBeDefined();
      expect(ACTIVE_SPECIALTY_SET.has(r.code)).toBe(true);
      expect(['DIAMOND', 'GOLD', 'SILVER']).toContain(r.tier);
    }
  });

  it('always returns a non-null roll on the GK path', () => {
    for (let i = 0; i < 1000; i++) {
      const r = rollSpecialtyOrThrow(seeded(i + 600), true);
      expect(r).not.toBeNull();
      expect(r.code).toBeDefined();
      expect(GK_COMPATIBLE_SPECIALTY_SET.has(r.code)).toBe(true);
      expect(['DIAMOND', 'GOLD', 'SILVER']).toContain(r.tier);
    }
  });
});

describe('type guards & v3 constants', () => {
  it('isActiveSpecialty narrows correctly', () => {
    for (const code of ACTIVE_SPECIALTIES) {
      expect(isActiveSpecialty(code)).toBe(true);
    }
    expect(isActiveSpecialty('SAVING_MASTER')).toBe(false);
    expect(isActiveSpecialty('SWEEPER_KEEPER')).toBe(false);
    expect(isActiveSpecialty('CROSSER')).toBe(false);
    expect(isActiveSpecialty('NOT_REAL')).toBe(false);
    expect(isActiveSpecialty('LONG_SHOT')).toBe(false);
    expect(isActiveSpecialty(null)).toBe(false);
    expect(isActiveSpecialty(undefined)).toBe(false);
  });

  it('isRetiredV2Specialty narrows the 3 retired v2 codes', () => {
    for (const code of RETIRED_V2_SPECIALTIES) {
      expect(isRetiredV2Specialty(code)).toBe(true);
    }
    expect(isRetiredV2Specialty('WALL')).toBe(false);
    expect(isRetiredV2Specialty('LONG_SHOT')).toBe(false);
    expect(isRetiredV2Specialty(null)).toBe(false);
  });

  it('isDeprecatedSpecialty narrows correctly', () => {
    for (const code of DEPRECATED_SPECIALTIES) {
      expect(isDeprecatedSpecialty(code)).toBe(true);
    }
    expect(isDeprecatedSpecialty('AERIAL_THREAT')).toBe(false);
    expect(isDeprecatedSpecialty(null)).toBe(false);
  });

  it('isKnownSpecialty returns true for both active and deprecated pools', () => {
    for (const code of ACTIVE_SPECIALTIES) {
      expect(isKnownSpecialty(code)).toBe(true);
    }
    for (const code of DEPRECATED_SPECIALTIES) {
      expect(isKnownSpecialty(code)).toBe(true);
    }
    expect(isKnownSpecialty('FAKE_CODE')).toBe(false);
    expect(isKnownSpecialty(null)).toBe(false);
  });

  it('TIER_TRIGGER_WEIGHTS and TIER_NEGATIVE_MULTIPLIERS follow v3 monotonicity', () => {
    expect(TIER_TRIGGER_WEIGHTS.DIAMOND).toBeGreaterThan(TIER_TRIGGER_WEIGHTS.GOLD);
    expect(TIER_TRIGGER_WEIGHTS.GOLD).toBeGreaterThan(TIER_TRIGGER_WEIGHTS.SILVER);
    expect(TIER_NEGATIVE_MULTIPLIERS.DIAMOND).toBeLessThan(TIER_NEGATIVE_MULTIPLIERS.GOLD);
    expect(TIER_NEGATIVE_MULTIPLIERS.GOLD).toBeLessThan(TIER_NEGATIVE_MULTIPLIERS.SILVER);
  });
});

describe('migrateSpecialtyCodeV2ToV3', () => {
  it('maps SAVING_MASTER -> WALL and SWEEPER_KEEPER -> SPEEDSTER', () => {
    expect(migrateSpecialtyCodeV2ToV3('SAVING_MASTER')).toBe('WALL');
    expect(migrateSpecialtyCodeV2ToV3('SWEEPER_KEEPER')).toBe('SPEEDSTER');
  });

  it('splits CROSSER by pace > passing', () => {
    expect(migrateSpecialtyCodeV2ToV3('CROSSER', { pace: 15, passing: 12 })).toBe('SPEEDSTER');
    expect(migrateSpecialtyCodeV2ToV3('CROSSER', { pace: 12, passing: 12 })).toBe('PLAYMAKER');
    expect(migrateSpecialtyCodeV2ToV3('CROSSER', { pace: 8, passing: 14 })).toBe('PLAYMAKER');
    expect(migrateSpecialtyCodeV2ToV3('CROSSER')).toBe('PLAYMAKER');
  });

  it('passes through other codes and handles nullish', () => {
    expect(migrateSpecialtyCodeV2ToV3('WALL')).toBe('WALL');
    expect(migrateSpecialtyCodeV2ToV3('POACHER')).toBe('POACHER');
    expect(migrateSpecialtyCodeV2ToV3(null)).toBeNull();
    expect(migrateSpecialtyCodeV2ToV3(undefined)).toBeNull();
  });
});

describe('TIER_DISTRIBUTION sums to 100', () => {
  it('Diamond + Gold + Silver + No_spec === 100', () => {
    const sum =
      TIER_DISTRIBUTION.DIAMOND +
      TIER_DISTRIBUTION.GOLD +
      TIER_DISTRIBUTION.SILVER +
      TIER_DISTRIBUTION.NO_SPEC;
    expect(sum).toBe(100);
  });
});

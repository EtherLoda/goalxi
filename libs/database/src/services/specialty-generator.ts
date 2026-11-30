/**
 * Specialty v3 generator.
 *
 * One roll decides three things at once:
 *   1. Does the player have a specialty at all?
 *      (Unified 40% has-spec / 60% no-spec for both outfield and GK)
 *   2. If yes, what tier?
 *      (4% Diamond / 12% Gold / 24% Silver — 1:3:6 ratio)
 *   3. If yes, which code?
 *      (Uniform over the position-appropriate pool via `getActivePool`:
 *       9 universal codes for outfield, 6 GK-compatible codes for GK)
 *
 * Pure function: takes a `rand` for testability. Default is `Math.random`.
 * Callers should pass a seeded RNG when reproducibility matters.
 */
import {
  ActiveCoreSpecialty,
  SpecialtyTier,
  TIER_DISTRIBUTION,
  getActivePool,
} from '../constants/specialty-codes';

export interface SpecialtyRoll {
  code: ActiveCoreSpecialty;
  tier: SpecialtyTier;
}

/**
 * Roll a single player's specialty. Returns `null` for the 60% of
 * players (both outfield and GK) who have no specialty.
 */
export function rollSpecialty(
  rand: () => number = Math.random,
  isGoalkeeper: boolean = false,
): SpecialtyRoll | null {
  const dist = TIER_DISTRIBUTION;

  // Single roll drives both the "has spec" decision and the tier:
  //   0–60  → no spec (60%)
  //   60–64 → DIAMOND (4%)
  //   64–76 → GOLD    (12%)
  //   76–100→ SILVER  (24%)
  const r = rand() * 100;
  if (r < dist.NO_SPEC) {
    return null;
  }

  let tier: SpecialtyTier;
  if (r < dist.NO_SPEC + dist.DIAMOND) {
    tier = 'DIAMOND';
  } else if (r < dist.NO_SPEC + dist.DIAMOND + dist.GOLD) {
    tier = 'GOLD';
  } else {
    tier = 'SILVER';
  }

  const pool = getActivePool(isGoalkeeper);
  const code = pool[Math.floor(rand() * pool.length)];
  return { code, tier };
}

/**
 * Same as `rollSpecialty` but with an explicit guarantee that the
 * returned roll carries a specialty. Useful for tests that want to
 * always exercise the non-null branch.
 */
export function rollSpecialtyOrThrow(
  rand: () => number = Math.random,
  isGoalkeeper: boolean = false,
): SpecialtyRoll {
  for (let attempt = 0; attempt < 15; attempt++) {
    const r = rollSpecialty(rand, isGoalkeeper);
    if (r !== null) return r;
  }
  const fallback: ActiveCoreSpecialty = isGoalkeeper
    ? 'WALL'
    : 'PLAYMAKER';
  return { code: fallback, tier: 'SILVER' };
}

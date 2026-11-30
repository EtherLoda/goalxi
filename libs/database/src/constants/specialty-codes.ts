/**
 * Core specialty v3 — universal 9-code pool, 6-code GK-compatible subset,
 * unified 40% tier distribution, and v2 → v3 code migration helper.
 *
 * The full v3 design (event-driven X-Factor, budget model, counterfactual
 * overrides, and negative events) is documented in `docs/specialty-v3-design.md`.
 *
 * Pools:
 *   - `ACTIVE_SPECIALTIES` (9): universal active codes rollable by outfield
 *     players (`AERIAL_THREAT`, `DRIBBLER`, `PLAYMAKER`, `TACKLER`, `WALL`,
 *     `SPEEDSTER`, `POACHER`, `COMPOSED`, `PHYSICAL_BEAST`).
 *   - `GK_COMPATIBLE_SPECIALTIES` (6): subset of `ACTIVE_SPECIALTIES` whose
 *     archetypes map cleanly onto goalkeeper duties (`WALL`, `SPEEDSTER`,
 *     `AERIAL_THREAT`, `COMPOSED`, `PLAYMAKER`, `PHYSICAL_BEAST`).
 *   - `RETIRED_V2_SPECIALTIES` (3): `CROSSER`, `SAVING_MASTER`, `SWEEPER_KEEPER`
 *     retired/merged in v3 and migrated via `migrateSpecialtyCodeV2ToV3`.
 *   - `DEPRECATED_SPECIALTIES` (11): 8 v1 legacy codes + 3 retired v2 codes.
 *     Generator never produces them.
 *
 * Backwards-compat aliases (`OUTFIELD_SPECIALTIES`, `GK_SPECIALTIES`,
 * `GOALKEEPER_TIER_DISTRIBUTION`, `TIER_MULTIPLIERS`) are kept so downstream
 * callers compile cleanly during the v3 rollout.
 */

// ────────────────────────────────────────────────────────────────────
// Active pool — 9 universal specialties
// ────────────────────────────────────────────────────────────────────

export const ACTIVE_SPECIALTIES = [
  'AERIAL_THREAT',
  'DRIBBLER',
  'PLAYMAKER',
  'TACKLER',
  'WALL',
  'SPEEDSTER',
  'POACHER',
  'COMPOSED',
  'PHYSICAL_BEAST',
] as const;

export type ActiveCoreSpecialty = (typeof ACTIVE_SPECIALTIES)[number];

// ────────────────────────────────────────────────────────────────────
// GK-compatible pool — 6 of the 9 universal specialties
// ────────────────────────────────────────────────────────────────────

export const GK_COMPATIBLE_SPECIALTIES = [
  'WALL',
  'SPEEDSTER',
  'AERIAL_THREAT',
  'COMPOSED',
  'PLAYMAKER',
  'PHYSICAL_BEAST',
] as const;

export type GoalkeeperCoreSpecialty = (typeof GK_COMPATIBLE_SPECIALTIES)[number];

// Backwards-compat pool aliases
export const OUTFIELD_SPECIALTIES = ACTIVE_SPECIALTIES;
export type OutfieldCoreSpecialty = ActiveCoreSpecialty;
export const GK_SPECIALTIES = GK_COMPATIBLE_SPECIALTIES;

// ────────────────────────────────────────────────────────────────────
// Retired v2 + Deprecated pool (11 codes)
// ────────────────────────────────────────────────────────────────────

export const RETIRED_V2_SPECIALTIES = [
  'CROSSER',
  'SAVING_MASTER',
  'SWEEPER_KEEPER',
] as const;

export type RetiredV2Specialty = (typeof RETIRED_V2_SPECIALTIES)[number];

export const DEPRECATED_SPECIALTIES = [
  'LONG_SHOT',
  'POSITIONING_MASTER',
  'FIRST_TOUCH',
  'COUNTER_ATTACK',
  'BOX_TO_BOX',
  'SET_PIECE_MASTER',
  'REBOUND_KING',
  'TARGET_MAN',
  ...RETIRED_V2_SPECIALTIES,
] as const;

export type DeprecatedCoreSpecialty = (typeof DEPRECATED_SPECIALTIES)[number];

// Combined union (legacy data may carry any historical code)
export type CoreSpecialtyCode = ActiveCoreSpecialty | DeprecatedCoreSpecialty;

// Runtime sets for O(1) membership checks
export const ACTIVE_SPECIALTY_SET: ReadonlySet<string> = new Set(ACTIVE_SPECIALTIES);
export const GK_COMPATIBLE_SPECIALTY_SET: ReadonlySet<string> = new Set(GK_COMPATIBLE_SPECIALTIES);
export const OUTFIELD_SPECIALTY_SET: ReadonlySet<string> = ACTIVE_SPECIALTY_SET;
export const GK_SPECIALTY_SET: ReadonlySet<string> = GK_COMPATIBLE_SPECIALTY_SET;
export const RETIRED_V2_SPECIALTY_SET: ReadonlySet<string> = new Set(RETIRED_V2_SPECIALTIES);
export const DEPRECATED_SPECIALTY_SET: ReadonlySet<string> = new Set(DEPRECATED_SPECIALTIES);

/**
 * Return the active specialty pool a player of the given type is
 * allowed to roll from. Outfield players roll from all 9 universal
 * codes; goalkeepers roll from the 6 GK-compatible universal codes.
 */
export function getActivePool(
  isGoalkeeper: boolean,
): readonly ActiveCoreSpecialty[] {
  return isGoalkeeper ? GK_COMPATIBLE_SPECIALTIES : ACTIVE_SPECIALTIES;
}

/**
 * Type guards. Use these instead of inline Set checks so type-narrowing
 * carries through to call sites.
 */
export function isActiveSpecialty(code: string | null | undefined): code is ActiveCoreSpecialty {
  return code != null && ACTIVE_SPECIALTY_SET.has(code);
}

export function isRetiredV2Specialty(code: string | null | undefined): code is RetiredV2Specialty {
  return code != null && RETIRED_V2_SPECIALTY_SET.has(code);
}

export function isDeprecatedSpecialty(
  code: string | null | undefined,
): code is DeprecatedCoreSpecialty {
  return code != null && DEPRECATED_SPECIALTY_SET.has(code);
}

export function isKnownSpecialty(code: string | null | undefined): code is CoreSpecialtyCode {
  return code != null && (ACTIVE_SPECIALTY_SET.has(code) || DEPRECATED_SPECIALTY_SET.has(code));
}

// ────────────────────────────────────────────────────────────────────
// Tier system
// ────────────────────────────────────────────────────────────────────

export const SPECIALTY_TIERS = ['DIAMOND', 'GOLD', 'SILVER'] as const;
export type SpecialtyTier = (typeof SPECIALTY_TIERS)[number];

/**
 * Legacy v2 multiplier applied to a specialty's base effect by tier.
 * Kept for the v2 bridge until Phase 2 removes `specialty.system.ts`'s
 * v2 hook table.
 */
export const TIER_MULTIPLIERS: Record<SpecialtyTier, number> = {
  DIAMOND: 1.4,
  GOLD: 1.0,
  SILVER: 0.7,
};

/**
 * v3 dynamic budget & trigger weight per tier.
 *   DIAMOND = 1.35
 *   GOLD    = 1.00
 *   SILVER  = 0.75
 */
export const TIER_TRIGGER_WEIGHTS: Record<SpecialtyTier, number> = {
  DIAMOND: 1.35,
  GOLD: 1.0,
  SILVER: 0.75,
};

/**
 * v3 negative-event protection multiplier per tier (lower = less prone
 * to negative specialty events).
 */
export const TIER_NEGATIVE_MULTIPLIERS: Record<SpecialtyTier, number> = {
  DIAMOND: 0.75,
  GOLD: 1.0,
  SILVER: 1.15,
};

/**
 * Unified v3 tier probability distribution at player generation time
 * (outfield and goalkeeper alike):
 *   40% have a specialty (4% DIAMOND / 12% GOLD / 24% SILVER — 1:3:6)
 *   60% NO_SPEC
 */
export const TIER_DISTRIBUTION = {
  DIAMOND: 4,
  GOLD: 12,
  SILVER: 24,
  NO_SPEC: 60,
} as const;

/**
 * Backwards-compat alias — v3 unifies outfield & GK at 40% has-spec.
 */
export const GOALKEEPER_TIER_DISTRIBUTION = TIER_DISTRIBUTION;

// ────────────────────────────────────────────────────────────────────
// v2 → v3 code migration helper
// ────────────────────────────────────────────────────────────────────

/**
 * Map a v2 specialty code to its v3 universal equivalent:
 *   - `SAVING_MASTER`  → `WALL`
 *   - `SWEEPER_KEEPER` → `SPEEDSTER`
 *   - `CROSSER`        → `pace > passing ? 'SPEEDSTER' : 'PLAYMAKER'`
 *   - Any other code (or null/undefined) passes through unchanged (`null` for nullish).
 */
export function migrateSpecialtyCodeV2ToV3(
  code: string | null | undefined,
  skills?: { pace?: number | null; passing?: number | null },
): string | null {
  if (code == null) return null;
  if (code === 'SAVING_MASTER') return 'WALL';
  if (code === 'SWEEPER_KEEPER') return 'SPEEDSTER';
  if (code === 'CROSSER') {
    const pace = skills?.pace ?? 0;
    const passing = skills?.passing ?? 0;
    return pace > passing ? 'SPEEDSTER' : 'PLAYMAKER';
  }
  return code;
}

// ────────────────────────────────────────────────────────────────────
// Primary attribute map (debug / UI tooltip only — NOT used for tier
// calculation).
// ────────────────────────────────────────────────────────────────────

export const CORE_SPECIALTY_PRIMARY_ATTRIBUTE: Record<CoreSpecialtyCode, string> = {
  // Active (9 universal)
  AERIAL_THREAT: 'strength',
  DRIBBLER: 'dribbling',
  PLAYMAKER: 'passing',
  TACKLER: 'defending',
  WALL: 'defending',
  SPEEDSTER: 'pace',
  POACHER: 'positioning',
  COMPOSED: 'composure',
  PHYSICAL_BEAST: 'strength',
  // Retired v2 (migrated to v3 codes)
  CROSSER: 'passing',
  SAVING_MASTER: 'gk_reflexes',
  SWEEPER_KEEPER: 'positioning',
  // Legacy v1 deprecated
  LONG_SHOT: 'finishing',
  POSITIONING_MASTER: 'positioning',
  FIRST_TOUCH: 'composure',
  COUNTER_ATTACK: 'pace',
  BOX_TO_BOX: 'pace',
  SET_PIECE_MASTER: 'freeKicks',
  REBOUND_KING: 'positioning',
  TARGET_MAN: 'strength',
};

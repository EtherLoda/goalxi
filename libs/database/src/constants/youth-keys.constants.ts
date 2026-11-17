/**
 * Single source of truth for the skill keys used by youth players and scout
 * candidates. Senior `PlayerEntity` reads from the same JSONB structure, so
 * these keys cover both youth and senior domains.
 *
 * The lists are intentionally small `as const` arrays — they are used both at
 * runtime (e.g. looping over a player's current skills) and at compile time
 * (e.g. `PlayerSkills` shape enforcement in `player.entity.ts`).
 */

/** All 10 skill keys tracked for an outfield player. */
export const OUTFIELD_KEYS = [
  'pace',
  'strength',
  'finishing',
  'passing',
  'dribbling',
  'defending',
  'positioning',
  'composure',
  'freeKicks',
  'penalties',
] as const;

/**
 * All 9 skill keys tracked for a goalkeeper.
 * Note: uses `aerial` (not `distribution`) — `GKTechnical.positioning` was
 * removed in the consolidation; GK reads `positioning` from `mental`.
 */
export const GK_KEYS = [
  'pace',
  'strength',
  'reflexes',
  'handling',
  'aerial',
  'positioning',
  'composure',
  'freeKicks',
  'penalties',
] as const;

export type OutfieldSkillKey = (typeof OUTFIELD_KEYS)[number];
export type GoalkeeperSkillKey = (typeof GK_KEYS)[number];
export type YouthSkillKey = OutfieldSkillKey | GoalkeeperSkillKey;

/** Return the appropriate skill-key list for a player type. */
export function getYouthSkillKeys(
  isGoalkeeper: boolean,
): readonly YouthSkillKey[] {
  return isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
}

/**
 * Minimum fraction of skills that must be revealed before promotion is
 * allowed. Outfield = 5/10, GK = 5/9 (Math.ceil rounds up).
 *
 * Historical note: this used to be the server-side promotion gate. RFC 0002
 * (D6) removed the gate — a youth player is promoted on the manager's word,
 * not on how many skills happen to be revealed. The constant is kept because
 * unfinished code paths and tests still import it; nothing in the live youth
 * flow reads it to decide anything.
 *
 * This number is the server-side gate that stops a raw client promoting
 * a 0-revealed youth straight to the senior squad. The FE's own checks
 * are cosmetic, so this constant is the only thing holding that line —
 * lowering it to "make promotion feel less restrictive" is a security
 * change wearing a UX costume.
 *
 * It also cannot be raised to "fix" the team-less-youth case: those rows
 * have `revealedSkills = []` permanently, so no value of this constant
 * makes them promotable. See *Known limitations* in `CLAUDE.md`.
 */
export const PROMOTION_REVEAL_THRESHOLD = 0.5;

/** Default weekly wage for a freshly promoted youth player (matches
 *  `PlayerEntity.currentWage` default). */
export const YOUTH_PROMOTION_DEFAULT_WAGE = 2000;

/** Default contract length in weeks for a freshly promoted youth player.
 *  Roughly 2 seasons at 16 weeks/season. */
export const YOUTH_PROMOTION_CONTRACT_WEEKS = 32;

// ---------------------------------------------------------------------------
// RFC 0002 — Youth Academy. These belong to the academy flow, not to the
// frozen post-RFC-0001 pipeline above.
// ---------------------------------------------------------------------------

/**
 * Training slots per week (D13). Exactly three players train in a week and
 * only the slot holders earn training points; everyone else on the roster
 * still plays the weekly youth match and still accrues match exposure for
 * *selection*, but gains no skill points that week.
 */
export const YOUTH_SLOT_COUNT = 3;

/**
 * RFC 0002 M1 recruitment. Intake is generated lazily the first time a
 * manager opens the signings page in a game week: three candidates for
 * a one-star academy, five at five stars. Extra scouting draws reuse the
 * same 3-per-week budget as senior scouting.
 */
export const YOUTH_INTAKE_SIZE = 3;
export const YOUTH_INTAKE_MAX = 5;
export const YOUTH_DRAW_CAP = 3;

/** Weekly wage of an academy player (D12): zero, so scouting carries no
 *  recurring cost and no roster-width penalty. */
export const YOUTH_FLAT_WAGE = 0;

/** Cost of releasing an academy player (D12): zero. */
export const YOUTH_RELEASE_FEE = 0;

/** Weekly wage while on a pre-contract (signed before promotion, still
 *  `is_youth = true`). */
export const PRE_CONTRACT_WAGE = 1500;
import { GAME_SETTINGS } from "./game.constants";

/**
 * Training system constants
 *
 * Age factor: 17 years = 1.0, decreasing linearly to 0.65 at age 36
 * Training cost per level: sigmoid curve, BASE=10, k=0.3, MID=10, SCALE=20
 * Weekly training points = BASE_WEEKLY × slotMultiplier × ageFactor × coachBonus
 *   where coachBonus = 1 + headBonus + relevantCategoryBonus
 */

export const TRAINING_SETTINGS = {
  /**
   * Direct specialized training points earned per GAME-YEAR, divided down to
   * the week the processor actually runs on.
   *
   * Calibrated to the senior career arc target with `cost(L) = L² + 20`:
   * a 17-year-old starting at all-7 skills, training under a Lv5 specialized
   * coach (coachBonus 1.25, 10-15% stamina intensity, 100% match exposure)
   * for 12 game-years (17 → 29), earns ~10,083–10,676 specialized TP —
   * matching the ~10,082–10,375 TP needed to raise 3 primary skills from
   * 7 → 18 and 5 remaining skills from 7 → 14.
   *
   * At `SEASON_LENGTH_WEEKS = 11`, `880 / 11 = 80` TP/week directly (with
   * no hidden 0.5 split multiplier).
   *
   * Holding the PER-YEAR figure constant keeps a player's development arc
   * independent of how long a season takes in wall-clock time — the same
   * reasoning as `DECLINE_BASE_RATE_PER_YEAR`.
   */
  BASE_WEEKLY_TRAINING_PER_YEAR: 880,

  /** Base training points earned per week — DERIVED, do not set directly. */
  get BASE_WEEKLY_TRAINING() {
    return (
      this.BASE_WEEKLY_TRAINING_PER_YEAR / GAME_SETTINGS.SEASON_LENGTH_WEEKS
    );
  },

  /** Training slot multipliers */
  ENHANCED_MULTIPLIER: 1.5,
  REGULAR_MULTIPLIER: 1.0,
  NONE_MULTIPLIER: 0,

  /** Age training factor: 1.0 at age 17, decreasing linearly */
  AGE_TRAINING_FACTOR: {
    MIN_AGE: 17,
    MIN_FACTOR: 1.0,
    MAX_AGE: 36,
    MAX_FACTOR: 0.65,
  },

  /** Coach bonus per level (5% per level) */
  COACH_BONUS_PER_LEVEL: 0.05,
};

/**
 * Calculate age factor using linear interpolation
 * age 17 = 1.0, age 36 = 0.65
 */
export function getAgeTrainingFactor(age: number): number {
  const { MIN_AGE, MIN_FACTOR, MAX_AGE, MAX_FACTOR } =
    TRAINING_SETTINGS.AGE_TRAINING_FACTOR;
  if (age <= MIN_AGE) return MIN_FACTOR;
  if (age >= MAX_AGE) return MAX_FACTOR;
  const slope = (MAX_FACTOR - MIN_FACTOR) / (MAX_AGE - MIN_AGE);
  return MIN_FACTOR + slope * (age - MIN_AGE);
}

/**
 * Calculate training cost for upgrading from `level` to `level + 1`
 * Formula: cost = level^2 + 20
 * Higher levels cost more, curve is monotonically increasing
 */
export function getSkillUpgradeCost(level: number): number {
  return level * level + 20;
}

/**
 * Total training cost to reach target level from start level
 */
export function getTotalTrainingCost(
  startLevel: number,
  targetLevel: number,
): number {
  let total = 0;
  for (let lvl = startLevel; lvl < targetLevel; lvl++) {
    total += getSkillUpgradeCost(lvl);
  }
  return total;
}

/**
 * Skill category to coach mapping
 * Key: StaffRole (without _COACH suffix)
 * Value: array of skill keys that belong to this category
 */
export const SKILL_CATEGORY_MAP: Record<string, string[]> = {
  physical: ["pace", "strength"],
  technical: ["finishing", "passing", "dribbling", "defending"],
  goalkeeper: ["reflexes", "handling", "aerial"],
  mental: ["positioning", "composure"],
  setPieces: ["freeKicks", "penalties"],
};

/**
 * Get which coach role handles which skill category
 */
export function getSkillCategory(skillKey: string): string | null {
  for (const [category, skills] of Object.entries(SKILL_CATEGORY_MAP)) {
    if (skills.includes(skillKey)) {
      return category;
    }
  }
  return null;
}

/**
 * Get staff role constant name from category name
 */
export function getCategoryCoachRole(category: string): string {
  const map: Record<string, string> = {
    physical: "STRENGTH_COACH",
    technical: "TECHNICAL_COACH",
    goalkeeper: "GOALKEEPER_COACH",
    mental: "PSYCHOLOGY_COACH",
    setPieces: "SET_PIECE_COACH",
  };
  return map[category] || "";
}

/**
 * Skill training speed multipliers — aligned with actual match-engine impact
 * across lane weights, push/shot duels, and GK save coefficients.
 * Range for regular skills: 0.85 - 1.20 (1.0 is baseline; set pieces 3.0).
 *
 * Core match-deciding skills train slower (0.85-0.95):
 *   reflexes (0.85), finishing (0.88), defending/pace (0.90),
 *   passing/handling (0.92), dribbling (0.95).
 * Secondary / narrower-trigger skills train faster (1.10-1.20):
 *   strength/positioning (1.10), aerial (1.15), composure (1.20).
 */
export const SKILL_TRAINING_SPEED: Record<string, number> = {
  // Outfield skills
  finishing: 0.88,
  defending: 0.9,
  dribbling: 0.95,
  passing: 0.92,
  pace: 0.9,
  strength: 1.1,
  // Mental skills (shared between outfield and GK)
  positioning: 1.1,
  composure: 1.2,
  // GK-only skills — prefix-free to match `getPlayerSkillKeys(true)`
  reflexes: 0.85,
  handling: 0.92,
  aerial: 1.15,
  // Set piece skills (3x speed - 选修技能，较快训练)
  freeKicks: 3.0,
  penalties: 3.0,
};

/**
 * Get training speed for a skill
 */
export function getSkillTrainingSpeed(skillKey: string): number {
  return SKILL_TRAINING_SPEED[skillKey] ?? 1.0;
}

// =====================
// PLAYER WAGE CALCULATION
// =====================

// Re-export from finance.constants (wage calculation belongs to finance, not training)
export {
  calculatePlayerWage,
  SKILL_WAGE_WEIGHT,
  GK_SKILL_WAGE_WEIGHT,
} from "./finance.constants";

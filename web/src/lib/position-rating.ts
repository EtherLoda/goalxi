/**
 * Position-specific match rating preview at 100% stamina.
 *
 * Mirrors the match engine's kickoff rating pipeline (`MatchEngine.generateSnapshotEvent`
 * + `ConditionSystem.getMultiplierWithFitnessFactor` + `calculatePositionFit` +
 * `gkRawRating` + `contributionToStars`) with `fitnessFactor = 1.0` (100% stamina).
 *
 * `web/` intentionally does not depend on `@goalxi/database`, so the weight
 * tables and condition constants are kept here as pure constants with no runtime
 * coupling to backend packages.
 */

import type { Player } from '@/lib/api';
import type {
  LineupMap,
  MatchAttitudeValue,
  PitchSlot,
  PitchWidthValue,
  TeamTacticCodeValue,
} from '@/components/tactics/types';

type SkillKey =
  | 'pace'
  | 'strength'
  | 'positioning'
  | 'composure'
  | 'finishing'
  | 'passing'
  | 'dribbling'
  | 'defending'
  | 'gk_reflexes'
  | 'gk_handling'
  | 'gk_aerial';

type SkillWeights = Partial<Record<SkillKey, number>>;

interface LaneWeights {
  attack: SkillWeights;
  possession: SkillWeights;
  defense: SkillWeights;
}

interface OutfieldMatrix {
  center: LaneWeights;
  left: LaneWeights;
  right: LaneWeights;
}

const GK_COEFFICIENTS = {
  gk_reflexes: 4,
  gk_handling: 2.5,
  positioning: 1.5,
  gk_aerial: 1,
  composure: 1,
} as const;

const CF_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { finishing: 18, positioning: 8, strength: 8, composure: 4, pace: 2, dribbling: 2 },
    possession: { passing: 2, dribbling: 4, strength: 4, composure: 2, positioning: 2 },
    defense: {},
  },
  left: {
    attack: { pace: 6, finishing: 6, dribbling: 2, positioning: 2 },
    possession: { passing: 4, composure: 2 },
    defense: {},
  },
  right: {
    attack: { pace: 6, finishing: 6, dribbling: 2, positioning: 2 },
    possession: { passing: 4, composure: 2 },
    defense: {},
  },
};

const CFL_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { finishing: 18, positioning: 8, strength: 6, composure: 4, pace: 2, dribbling: 2 },
    possession: { passing: 2, dribbling: 4, strength: 2, composure: 2 },
    defense: {},
  },
  left: {
    attack: { pace: 10, finishing: 10, dribbling: 6, positioning: 4, composure: 2 },
    possession: { passing: 8, dribbling: 4, composure: 2 },
    defense: {},
  },
  right: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const CFR_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { finishing: 18, positioning: 8, strength: 6, composure: 4, pace: 2, dribbling: 2 },
    possession: { passing: 2, dribbling: 4, strength: 2, composure: 2 },
    defense: {},
  },
  right: {
    attack: { pace: 10, finishing: 10, dribbling: 6, positioning: 4, composure: 2 },
    possession: { passing: 8, dribbling: 4, composure: 2 },
    defense: {},
  },
  left: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const LW_WEIGHTS: OutfieldMatrix = {
  left: {
    attack: { pace: 14, dribbling: 12, passing: 4, finishing: 4, positioning: 2, composure: 2, strength: 2 },
    possession: { dribbling: 8, pace: 6, passing: 8, composure: 2 },
    defense: { pace: 2, defending: 2, positioning: 2 },
  },
  center: {
    attack: { finishing: 8, dribbling: 6, pace: 4, positioning: 2, composure: 2 },
    possession: { dribbling: 2, passing: 2 },
    defense: {},
  },
  right: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const RW_WEIGHTS: OutfieldMatrix = {
  right: {
    attack: { pace: 14, dribbling: 12, passing: 4, finishing: 4, positioning: 2, composure: 2, strength: 2 },
    possession: { dribbling: 8, pace: 6, passing: 8, composure: 2 },
    defense: { pace: 2, defending: 2, positioning: 2 },
  },
  center: {
    attack: { finishing: 8, dribbling: 6, pace: 4, positioning: 2, composure: 2 },
    possession: { dribbling: 2, passing: 2 },
    defense: {},
  },
  left: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const AM_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 8, dribbling: 8, finishing: 10, composure: 4, positioning: 2, pace: 2 },
    possession: { passing: 6, dribbling: 4, positioning: 2, composure: 2, strength: 2 },
    defense: { defending: 4, positioning: 2 },
  },
  left: {
    attack: { passing: 4, dribbling: 4, pace: 2, finishing: 2, composure: 2 },
    possession: { passing: 4, dribbling: 2, strength: 2 },
    defense: {},
  },
  right: {
    attack: { passing: 4, dribbling: 4, pace: 2, finishing: 2, composure: 2 },
    possession: { passing: 4, dribbling: 2, strength: 2 },
    defense: {},
  },
};

const AML_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 8, dribbling: 8, finishing: 10, composure: 4, positioning: 2, pace: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2, composure: 2, strength: 2 },
    defense: { defending: 4, positioning: 2 },
  },
  left: {
    attack: { passing: 8, dribbling: 8, pace: 4, finishing: 2, composure: 4 },
    possession: { passing: 8, dribbling: 6, positioning: 2, strength: 2 },
    defense: {},
  },
  right: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const AMR_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 8, dribbling: 8, finishing: 10, composure: 4, positioning: 2, pace: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2, composure: 2, strength: 2 },
    defense: { defending: 4, positioning: 2 },
  },
  right: {
    attack: { passing: 8, dribbling: 8, pace: 4, finishing: 2, composure: 4 },
    possession: { passing: 8, dribbling: 6, positioning: 2, strength: 2 },
    defense: {},
  },
  left: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const CM_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 6, dribbling: 4, finishing: 4, composure: 2 },
    possession: { passing: 8, dribbling: 4, positioning: 4, composure: 4, strength: 2 },
    defense: { defending: 6, positioning: 4, pace: 2, strength: 2 },
  },
  left: {
    attack: { passing: 4, dribbling: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2, strength: 2 },
    defense: { defending: 4, positioning: 2, pace: 2 },
  },
  right: {
    attack: { passing: 4, dribbling: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2, strength: 2 },
    defense: { defending: 4, positioning: 2, pace: 2 },
  },
};

const CML_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 4, dribbling: 4, finishing: 2, composure: 2 },
    possession: { passing: 6, dribbling: 2, positioning: 4, composure: 4, strength: 2 },
    defense: { defending: 4, positioning: 4, strength: 2 },
  },
  left: {
    attack: { passing: 8, dribbling: 4, finishing: 2 },
    possession: { passing: 8, dribbling: 6, positioning: 4, strength: 2 },
    defense: { defending: 8, positioning: 4, pace: 4 },
  },
  right: {
    attack: { passing: 2 },
    possession: { passing: 2, strength: 2 },
    defense: { defending: 2, pace: 2 },
  },
};

const CMR_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 4, dribbling: 4, finishing: 2, composure: 2 },
    possession: { passing: 6, dribbling: 2, positioning: 4, composure: 4, strength: 2 },
    defense: { defending: 4, positioning: 4, strength: 2 },
  },
  right: {
    attack: { passing: 8, dribbling: 4, finishing: 2 },
    possession: { passing: 8, dribbling: 6, positioning: 4, strength: 2 },
    defense: { defending: 8, positioning: 4, pace: 4 },
  },
  left: {
    attack: { passing: 2 },
    possession: { passing: 2, strength: 2 },
    defense: { defending: 2, pace: 2 },
  },
};

const DM_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 4 },
    possession: { passing: 6, dribbling: 4, positioning: 2, composure: 2, pace: 2 },
    defense: { defending: 14, positioning: 4, strength: 8, composure: 4, pace: 2 },
  },
  left: {
    attack: { passing: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2 },
    defense: { defending: 6, positioning: 4, strength: 2, pace: 2 },
  },
  right: {
    attack: { passing: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2 },
    defense: { defending: 6, positioning: 4, strength: 2, pace: 2 },
  },
};

const DML_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 4 },
    possession: { passing: 4, dribbling: 2, positioning: 2, composure: 2, pace: 2 },
    defense: { defending: 14, positioning: 4, strength: 8, composure: 4, pace: 2 },
  },
  left: {
    attack: { passing: 4 },
    possession: { passing: 10, dribbling: 6, positioning: 4 },
    defense: { defending: 12, positioning: 8, strength: 4, pace: 4 },
  },
  right: {
    attack: {},
    possession: {},
    defense: {},
  },
};

const DMR_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 4 },
    possession: { passing: 4, dribbling: 2, positioning: 2, composure: 2, pace: 2 },
    defense: { defending: 14, positioning: 4, strength: 8, composure: 4, pace: 2 },
  },
  right: {
    attack: { passing: 4 },
    possession: { passing: 10, dribbling: 6, positioning: 4 },
    defense: { defending: 12, positioning: 8, strength: 4, pace: 4 },
  },
  left: {
    attack: {},
    possession: {},
    defense: {},
  },
};

const WML_WEIGHTS: OutfieldMatrix = {
  left: {
    attack: { pace: 10, dribbling: 8, passing: 4, finishing: 2 },
    possession: { dribbling: 6, pace: 6, passing: 8, positioning: 6, composure: 2 },
    defense: { defending: 10, positioning: 4, pace: 4, strength: 2 },
  },
  center: {
    attack: { finishing: 4, dribbling: 4, pace: 2, passing: 4, composure: 2 },
    possession: { dribbling: 2, passing: 2, positioning: 2, strength: 2 },
    defense: {},
  },
  right: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const WMR_WEIGHTS: OutfieldMatrix = {
  right: {
    attack: { pace: 10, dribbling: 8, passing: 4, finishing: 2 },
    possession: { dribbling: 6, pace: 6, passing: 8, positioning: 6, composure: 2 },
    defense: { defending: 10, positioning: 4, pace: 4, strength: 2 },
  },
  center: {
    attack: { finishing: 4, dribbling: 4, pace: 2, passing: 4, composure: 2 },
    possession: { dribbling: 2, passing: 2, positioning: 2, strength: 2 },
    defense: {},
  },
  left: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const CB_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 4 },
    possession: { passing: 4, dribbling: 4, composure: 4 },
    defense: { defending: 16, positioning: 8, strength: 10, pace: 4, composure: 2 },
  },
  left: {
    attack: {},
    possession: { passing: 2, composure: 2 },
    defense: { defending: 10, positioning: 4, strength: 2, pace: 2 },
  },
  right: {
    attack: {},
    possession: { passing: 2, composure: 2 },
    defense: { defending: 10, positioning: 4, strength: 2, pace: 2 },
  },
};

const CBL_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 2 },
    possession: { passing: 2, dribbling: 4, composure: 2 },
    defense: { defending: 14, positioning: 6, strength: 8, pace: 2, composure: 2 },
  },
  left: {
    attack: { passing: 2 },
    possession: { passing: 6, composure: 4 },
    defense: { defending: 20, positioning: 8, strength: 4, pace: 6 },
  },
  right: {
    attack: {},
    possession: { composure: 2 },
    defense: { defending: 2, positioning: 2, strength: 2 },
  },
};

const CBR_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 2 },
    possession: { passing: 2, dribbling: 4, composure: 2 },
    defense: { defending: 14, positioning: 6, strength: 8, pace: 2, composure: 2 },
  },
  right: {
    attack: { passing: 2 },
    possession: { passing: 6, composure: 4 },
    defense: { defending: 20, positioning: 8, strength: 4, pace: 6 },
  },
  left: {
    attack: {},
    possession: { composure: 2 },
    defense: { defending: 2, positioning: 2, strength: 2 },
  },
};

const LB_WEIGHTS: OutfieldMatrix = {
  left: {
    attack: { passing: 4, dribbling: 4, pace: 6, finishing: 2, composure: 2 },
    possession: { passing: 8, dribbling: 4, pace: 2, composure: 2 },
    defense: { defending: 20, positioning: 12, pace: 8, strength: 4, composure: 2 },
  },
  center: {
    attack: {},
    possession: { dribbling: 2 },
    defense: { defending: 8, positioning: 2, pace: 2, strength: 2 },
  },
  right: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const RB_WEIGHTS: OutfieldMatrix = {
  right: {
    attack: { passing: 4, dribbling: 4, pace: 6, finishing: 2, composure: 2 },
    possession: { passing: 8, dribbling: 4, pace: 2, composure: 2 },
    defense: { defending: 20, positioning: 12, pace: 8, strength: 4, composure: 2 },
  },
  center: {
    attack: {},
    possession: { dribbling: 2 },
    defense: { defending: 8, positioning: 2, pace: 2, strength: 2 },
  },
  left: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const WBL_WEIGHTS: OutfieldMatrix = {
  left: {
    attack: { pace: 10, passing: 6, dribbling: 6, finishing: 4, strength: 2, composure: 2 },
    possession: { passing: 8, dribbling: 6, pace: 6, composure: 2 },
    defense: { defending: 14, positioning: 6, pace: 4, strength: 4 },
  },
  center: {
    attack: {},
    possession: { dribbling: 2, composure: 2 },
    defense: { defending: 6, positioning: 2, pace: 2, strength: 2 },
  },
  right: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

const WBR_WEIGHTS: OutfieldMatrix = {
  right: {
    attack: { pace: 10, passing: 6, dribbling: 6, finishing: 4, strength: 2, composure: 2 },
    possession: { passing: 8, dribbling: 6, pace: 6, composure: 2 },
    defense: { defending: 14, positioning: 6, pace: 4, strength: 4 },
  },
  center: {
    attack: {},
    possession: { dribbling: 2, composure: 2 },
    defense: { defending: 6, positioning: 2, pace: 2, strength: 2 },
  },
  left: {
    attack: { passing: 4 },
    possession: {},
    defense: {},
  },
};

/** Maps every canonical PitchSlot to its engine weight matrix. */
const OUTFIELD_MATRIX_BY_SLOT: Record<Exclude<PitchSlot, 'GK'>, OutfieldMatrix> = {
  CF: CF_WEIGHTS,
  CFL: CFL_WEIGHTS,
  CFR: CFR_WEIGHTS,
  LW: LW_WEIGHTS,
  RW: RW_WEIGHTS,
  CAM: AM_WEIGHTS,
  CAML: AML_WEIGHTS,
  CAMR: AMR_WEIGHTS,
  LM: WML_WEIGHTS,
  RM: WMR_WEIGHTS,
  CM: CM_WEIGHTS,
  CML: CML_WEIGHTS,
  CMR: CMR_WEIGHTS,
  DMF: DM_WEIGHTS,
  DMFL: DML_WEIGHTS,
  DMFR: DMR_WEIGHTS,
  LB: LB_WEIGHTS,
  RB: RB_WEIGHTS,
  LWB: WBL_WEIGHTS,
  RWB: WBR_WEIGHTS,
  CB: CB_WEIGHTS,
  CBL: CBL_WEIGHTS,
  CBR: CBR_WEIGHTS,
};

const FORM_MIN = 1.0;
const FORM_PEAK = 8.0;
const FORM_FLOOR = 0.55;
const FORM_CURVE_A = 0.25;
const FORM_DEFAULT = 4.5;
const E_BASE_BONUS = 0.03;
const E_LIMIT_BONUS = 0.22;
const E_GROWTH_K = 100.0;

function fullStaminaMultiplier(form: number, experience: number): number {
  const rawForm = Number.isFinite(form) ? form : FORM_DEFAULT;
  const safeForm = Math.max(FORM_MIN, Math.min(FORM_PEAK, rawForm));
  const span = FORM_PEAK - FORM_MIN;
  const pct =
    (1 - Math.exp(-FORM_CURVE_A * (safeForm - FORM_MIN))) /
    (1 - Math.exp(-FORM_CURVE_A * span));
  const statusFactor = FORM_FLOOR + (1 - FORM_FLOOR) * pct;

  const safeExp = Number.isFinite(experience) ? Math.max(0, experience) : 0;
  const expFactor = 1 + E_BASE_BONUS + (E_LIMIT_BONUS * safeExp) / (safeExp + E_GROWTH_K);

  // fitnessFactor === 1.0 at 100% stamina.
  return Math.round(statusFactor * expFactor * 1000) / 1000;
}

function extractSkillMap(player: Player): Record<SkillKey, number> {
  const skills = player.currentSkills;
  const physical = skills?.physical ?? {};
  const technical = skills?.technical ?? {};
  const mental = skills?.mental ?? {};

  return {
    pace: typeof physical.pace === 'number' ? physical.pace : 0,
    strength: typeof physical.strength === 'number' ? physical.strength : 0,
    positioning: typeof mental.positioning === 'number' ? mental.positioning : 0,
    composure: typeof mental.composure === 'number' ? mental.composure : 0,
    finishing: typeof technical.finishing === 'number' ? technical.finishing : 0,
    passing: typeof technical.passing === 'number' ? technical.passing : 0,
    dribbling: typeof technical.dribbling === 'number' ? technical.dribbling : 0,
    defending: typeof technical.defending === 'number' ? technical.defending : 0,
    // Match `toSimulationPlayer`: outfield players do not carry GK-only skills.
    gk_reflexes: player.isGoalkeeper && typeof technical.reflexes === 'number' ? technical.reflexes : 0,
    gk_handling: player.isGoalkeeper && typeof technical.handling === 'number' ? technical.handling : 0,
    gk_aerial: player.isGoalkeeper && typeof technical.aerial === 'number' ? technical.aerial : 0,
  };
}

function outfieldPositionFit(attrs: Record<SkillKey, number>, matrix: OutfieldMatrix): number {
  let totalScore = 0;
  let totalWeight = 0;
  const lanes = ['center', 'left', 'right'] as const;
  const phases = ['attack', 'possession', 'defense'] as const;

  for (const lane of lanes) {
    const laneData = matrix[lane];
    for (const phase of phases) {
      const weights = laneData[phase];
      for (const [key, weight] of Object.entries(weights)) {
        if (typeof weight === 'number') {
          totalScore += (attrs[key as SkillKey] ?? 0) * weight;
          totalWeight += weight;
        }
      }
    }
  }

  if (totalWeight === 0) return 0;
  return Math.round((totalScore / (totalWeight * 20)) * 100);
}

function contributionToStars(contribution: number): number {
  const i = Math.floor(contribution / 1.5);
  return i <= 0 ? 0 : i * 0.25;
}

/**
 * Compute a player's engine-equivalent star rating (`0–20+`) for a specific
 * pitch slot assuming 100% stamina (`fitnessFactor = 1.0`).
 */
export function calculateFullStaminaSlotRating(player: Player, slot: PitchSlot): number {
  const attrs = extractSkillMap(player);
  const multiplier = fullStaminaMultiplier(player.form, player.experience);

  if (slot === 'GK') {
    const injuryPenalty =
      !player.injuryState ? 1.0 : player.injuryState === 'minor' ? 0.95 : 0;
    const rawGk =
      (attrs.gk_reflexes * GK_COEFFICIENTS.gk_reflexes +
        attrs.gk_handling * GK_COEFFICIENTS.gk_handling +
        attrs.positioning * GK_COEFFICIENTS.positioning +
        attrs.gk_aerial * GK_COEFFICIENTS.gk_aerial +
        attrs.composure * GK_COEFFICIENTS.composure) *
      injuryPenalty;
    const gkRating = parseFloat(rawGk.toFixed(2));
    return contributionToStars((gkRating * multiplier) / 2.0);
  }

  const fit = outfieldPositionFit(attrs, OUTFIELD_MATRIX_BY_SLOT[slot]);
  return contributionToStars(fit * multiplier);
}

// ============================================================================
// Team-level 3-lane strength preview (current form, 100% stamina)
// ============================================================================

export type LaneKey = 'left' | 'center' | 'right';
export type PhaseKey = 'attack' | 'possession' | 'defense';

export interface LaneStrengthSnapshot {
  attack: number;
  possession: number;
  defense: number;
}

export interface TeamLaneStrengths {
  left: LaneStrengthSnapshot;
  center: LaneStrengthSnapshot;
  right: LaneStrengthSnapshot;
}

/** Mirrors `engine/src/engine/tactics/tactics-presets.ts` WIDTH_MODIFIERS. */
const WIDTH_MODIFIERS: Record<PitchWidthValue, Record<LaneKey, number>> = {
  narrow: { left: 0.93, center: 1.1, right: 0.93 },
  balanced: { left: 1.0, center: 1.0, right: 1.0 },
  wide: { left: 1.07, center: 0.9, right: 1.07 },
};

type LanePhaseMultipliers = Record<LaneKey, Record<PhaseKey, number>>;

const ALL_LANES = (attack: number, possession: number, defense: number): LanePhaseMultipliers => ({
  left: { attack, possession, defense },
  center: { attack, possession, defense },
  right: { attack, possession, defense },
});

/** Mirrors `engine/src/engine/tactics/team-tactics.ts` TACTIC_STYLES.lanePhaseMultipliers. */
const TEAM_TACTIC_LANE_PHASE_MODIFIERS: Record<TeamTacticCodeValue, LanePhaseMultipliers> = {
  possession: ALL_LANES(0.97, 1.07, 0.97),
  high_press: ALL_LANES(1.04, 1.04, 0.98),
  counter: ALL_LANES(0.96, 0.94, 1.04),
  central: {
    left: { attack: 0.93, possession: 0.94, defense: 0.96 },
    center: { attack: 1.1, possession: 1.08, defense: 1.05 },
    right: { attack: 0.93, possession: 0.94, defense: 0.96 },
  },
  wings: {
    left: { attack: 1.08, possession: 1.05, defense: 1.03 },
    center: { attack: 0.89, possession: 0.93, defense: 0.95 },
    right: { attack: 1.08, possession: 1.05, defense: 1.03 },
  },
};

/** Mirrors `libs/database/src/services/morale-calculator.ts` MORALE_ENGINE_TUNING (v2: attack & possession only). */
const MORALE_PER_LEVEL_RATE = 0.06;
const MORALE_NEUTRAL_LEVEL = 5;

const ATTITUDE_STRENGTH_MODIFIERS: Record<MatchAttitudeValue, number> = {
  relaxed: 0.85,
  normal: 1.0,
  all_out: 1.15,
};

const LANES: readonly LaneKey[] = ['left', 'center', 'right'];
const PHASES: readonly PhaseKey[] = ['attack', 'possession', 'defense'];

function calculateRawPhaseContribution(
  attrs: Record<SkillKey, number>,
  weights: SkillWeights,
  injuryPenalty: number,
): number {
  let totalScore = 0;
  for (const [key, weight] of Object.entries(weights)) {
    if (typeof weight === 'number') {
      totalScore += (attrs[key as SkillKey] ?? 0) * weight * injuryPenalty;
    }
  }
  return Math.round(totalScore * 100) / 100;
}

/**
 * Compute the lineup's 3-lane (left / center / right) × 3-phase (attack /
 * possession / defense) ratings on the engine's 0–20 display scale, using each
 * starter's current form & experience at 100% stamina (`fitnessFactor = 1.0`),
 * plus active pitch width and team tactic multipliers.
 *
 * Mirrors `Team.updateSnapshot()` + `MatchEngine.formatLanes()` (`/100`,
 * rounded to 1 decimal place).
 */
export function calculateFullStaminaLaneStrengths(
  lineup: LineupMap,
  playersById: Map<number, Player>,
  options: {
    pitchWidth?: PitchWidthValue;
    teamTactic?: TeamTacticCodeValue | null;
    matchAttitude?: MatchAttitudeValue;
    /** Team morale integer tier (0..10, neutral = 5). Scales attack & possession only. */
    moraleLevel?: number;
  } = {},
): TeamLaneStrengths {
  const raw: TeamLaneStrengths = {
    left: { attack: 0, possession: 0, defense: 0 },
    center: { attack: 0, possession: 0, defense: 0 },
    right: { attack: 0, possession: 0, defense: 0 },
  };

  for (const [slotKey, playerId] of Object.entries(lineup) as [PitchSlot, number | null | undefined][]) {
    if (!playerId || slotKey === 'GK') continue;
    const player = playersById.get(playerId);
    if (!player) continue;
    const matrix = OUTFIELD_MATRIX_BY_SLOT[slotKey];
    if (!matrix) continue;

    const attrs = extractSkillMap(player);
    const injuryPenalty = !player.injuryState ? 1.0 : player.injuryState === 'minor' ? 0.95 : 0;
    const playerMult = fullStaminaMultiplier(player.form, player.experience);

    for (const lane of LANES) {
      const laneWeights = matrix[lane];
      for (const phase of PHASES) {
        const contribution = calculateRawPhaseContribution(
          attrs,
          laneWeights[phase],
          injuryPenalty,
        );
        raw[lane][phase] += contribution * playerMult;
      }
    }
  }

  const widthMults = WIDTH_MODIFIERS[options.pitchWidth ?? 'balanced'];
  const tacticMults = options.teamTactic
    ? TEAM_TACTIC_LANE_PHASE_MODIFIERS[options.teamTactic]
    : null;
  const safeMoraleLevel =
    typeof options.moraleLevel === 'number' && Number.isFinite(options.moraleLevel)
      ? Math.max(0, Math.min(10, Math.floor(options.moraleLevel)))
      : MORALE_NEUTRAL_LEVEL;
  const moraleBaseMult = Math.max(
    0.5,
    1 + (safeMoraleLevel - MORALE_NEUTRAL_LEVEL) * MORALE_PER_LEVEL_RATE,
  );
  const attitudeMult =
    ATTITUDE_STRENGTH_MODIFIERS[options.matchAttitude ?? 'normal'];
  const attackPossMult = moraleBaseMult * attitudeMult;

  const result: TeamLaneStrengths = {
    left: { attack: 0, possession: 0, defense: 0 },
    center: { attack: 0, possession: 0, defense: 0 },
    right: { attack: 0, possession: 0, defense: 0 },
  };

  for (const lane of LANES) {
    const wm = widthMults[lane];
    const tm = tacticMults?.[lane];
    for (const phase of PHASES) {
      const moralePhaseMult = phase === 'defense' ? 1 : attackPossMult;
      const scaled =
        raw[lane][phase] * wm * (tm ? tm[phase] : 1) * moralePhaseMult;
      // Match Team.updateSnapshot() /120 scale + 0.2 floor step (.0/.2/.4/.6/.8)
      const inScale = Math.max(0, scaled / 120);
      result[lane][phase] = Math.round(Math.floor((inScale + 1e-6) * 5) * 2) / 10;
    }
  }

  return result;
}

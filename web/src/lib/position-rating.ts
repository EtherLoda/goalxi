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
import type { PitchSlot } from '@/components/tactics/types';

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
    attack: { finishing: 16, positioning: 6, strength: 6, composure: 4, pace: 4, dribbling: 4 },
    possession: { passing: 6, dribbling: 4, strength: 2 },
    defense: {},
  },
  left: {
    attack: { pace: 6, finishing: 6, dribbling: 4, passing: 2 },
    possession: { passing: 6 },
    defense: {},
  },
  right: {
    attack: { pace: 6, finishing: 6, dribbling: 4, passing: 2 },
    possession: { passing: 6 },
    defense: {},
  },
};

const LW_WEIGHTS: OutfieldMatrix = {
  left: {
    attack: { pace: 16, dribbling: 12, passing: 4, finishing: 4, strength: 2 },
    possession: { dribbling: 8, pace: 4, passing: 6 },
    defense: { pace: 4, defending: 2 },
  },
  center: {
    attack: { finishing: 6, dribbling: 6, pace: 4, passing: 4 },
    possession: { dribbling: 4, passing: 4, pace: 2 },
    defense: {},
  },
  right: {
    attack: { passing: 6 },
    possession: {},
    defense: {},
  },
};

const RW_WEIGHTS: OutfieldMatrix = {
  right: {
    attack: { pace: 16, dribbling: 12, passing: 4, finishing: 4, strength: 2 },
    possession: { dribbling: 8, pace: 4, passing: 6 },
    defense: { pace: 4, defending: 2 },
  },
  center: {
    attack: { finishing: 6, dribbling: 6, pace: 4, passing: 4 },
    possession: { dribbling: 4, passing: 4, pace: 2 },
    defense: {},
  },
  left: {
    attack: { passing: 6 },
    possession: {},
    defense: {},
  },
};

const AM_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 10, dribbling: 12, finishing: 6, pace: 4 },
    possession: { passing: 10, dribbling: 6, positioning: 2 },
    defense: { defending: 4, positioning: 2 },
  },
  left: {
    attack: { passing: 6, dribbling: 6, pace: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2 },
    defense: {},
  },
  right: {
    attack: { passing: 6, dribbling: 6, pace: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2 },
    defense: {},
  },
};

const AML_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 10, dribbling: 12, finishing: 6, pace: 4 },
    possession: { passing: 10, dribbling: 6, positioning: 2 },
    defense: { defending: 4, positioning: 2 },
  },
  left: {
    attack: { passing: 12, dribbling: 10, pace: 4 },
    possession: { passing: 8, dribbling: 4, positioning: 2 },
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
    attack: { passing: 10, dribbling: 12, finishing: 6, pace: 4 },
    possession: { passing: 10, dribbling: 6, positioning: 2 },
    defense: { defending: 4, positioning: 2 },
  },
  right: {
    attack: { passing: 12, dribbling: 10, pace: 4 },
    possession: { passing: 8, dribbling: 4, positioning: 2 },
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
    attack: { passing: 8, dribbling: 4, finishing: 4 },
    possession: { passing: 12, dribbling: 6, positioning: 4, composure: 2 },
    defense: { defending: 8, positioning: 4, pace: 2, composure: 2 },
  },
  left: {
    attack: { passing: 4, dribbling: 2 },
    possession: { passing: 6, dribbling: 4, positioning: 2 },
    defense: { defending: 4, positioning: 2 },
  },
  right: {
    attack: { passing: 4, dribbling: 2 },
    possession: { passing: 6, dribbling: 4, positioning: 2 },
    defense: { defending: 4, positioning: 2 },
  },
};

const DM_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 4 },
    possession: { passing: 8, dribbling: 4, positioning: 4, pace: 2 },
    defense: { defending: 12, positioning: 8, strength: 4, composure: 4, pace: 2 },
  },
  left: {
    attack: { passing: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2 },
    defense: { defending: 6, positioning: 4, pace: 2, strength: 2 },
  },
  right: {
    attack: { passing: 2 },
    possession: { passing: 4, dribbling: 2, positioning: 2 },
    defense: { defending: 6, positioning: 4, pace: 2, strength: 2 },
  },
};

const DML_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 4 },
    possession: { passing: 8, dribbling: 4, positioning: 4, pace: 2 },
    defense: { defending: 12, positioning: 8, strength: 4, composure: 4, pace: 2 },
  },
  left: {
    attack: { passing: 4 },
    possession: { passing: 8, dribbling: 4, positioning: 4 },
    defense: { defending: 12, positioning: 8, pace: 4, strength: 4 },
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
    possession: { passing: 8, dribbling: 4, positioning: 4, pace: 2 },
    defense: { defending: 12, positioning: 8, strength: 4, composure: 4, pace: 2 },
  },
  right: {
    attack: { passing: 4 },
    possession: { passing: 8, dribbling: 4, positioning: 4 },
    defense: { defending: 12, positioning: 8, pace: 4, strength: 4 },
  },
  left: {
    attack: {},
    possession: {},
    defense: {},
  },
};

const WML_WEIGHTS: OutfieldMatrix = {
  left: {
    attack: { pace: 10, dribbling: 10, passing: 4, finishing: 2 },
    possession: { dribbling: 8, pace: 4, passing: 8, positioning: 4 },
    defense: { pace: 4, defending: 4, positioning: 2 },
  },
  center: {
    attack: { finishing: 4, dribbling: 6, pace: 4, passing: 4 },
    possession: { dribbling: 6, passing: 6, pace: 2, positioning: 2 },
    defense: {},
  },
  right: {
    attack: { passing: 6 },
    possession: {},
    defense: {},
  },
};

const WMR_WEIGHTS: OutfieldMatrix = {
  right: {
    attack: { pace: 10, dribbling: 10, passing: 4, finishing: 2 },
    possession: { dribbling: 8, pace: 4, passing: 8, positioning: 4 },
    defense: { pace: 4, defending: 4, positioning: 2 },
  },
  center: {
    attack: { finishing: 4, dribbling: 6, pace: 4, passing: 4 },
    possession: { dribbling: 6, passing: 6, pace: 2, positioning: 2 },
    defense: {},
  },
  left: {
    attack: { passing: 6 },
    possession: {},
    defense: {},
  },
};

const CB_WEIGHTS: OutfieldMatrix = {
  center: {
    attack: { passing: 4 },
    possession: { passing: 12, dribbling: 4 },
    defense: { defending: 16, positioning: 8, strength: 8, pace: 4 },
  },
  left: {
    attack: {},
    possession: { passing: 4, dribbling: 2 },
    defense: { defending: 8, positioning: 4, pace: 2, strength: 2 },
  },
  right: {
    attack: {},
    possession: { passing: 4, dribbling: 2 },
    defense: { defending: 8, positioning: 4, pace: 2, strength: 2 },
  },
};

const LB_WEIGHTS: OutfieldMatrix = {
  left: {
    attack: { passing: 8, dribbling: 4, pace: 6, finishing: 2 },
    possession: { passing: 8, dribbling: 4, pace: 2 },
    defense: { defending: 16, positioning: 8, pace: 8, strength: 2, composure: 2 },
  },
  center: {
    attack: {},
    possession: { passing: 4, dribbling: 2 },
    defense: { defending: 8, positioning: 4, pace: 2, strength: 2 },
  },
  right: {
    attack: { passing: 8 },
    possession: {},
    defense: {},
  },
};

const RB_WEIGHTS: OutfieldMatrix = {
  right: {
    attack: { passing: 8, dribbling: 4, pace: 6, finishing: 2 },
    possession: { passing: 8, dribbling: 4, pace: 2 },
    defense: { defending: 16, positioning: 8, pace: 8, strength: 2, composure: 2 },
  },
  center: {
    attack: {},
    possession: { passing: 4, dribbling: 2 },
    defense: { defending: 8, positioning: 4, pace: 2, strength: 2 },
  },
  left: {
    attack: { passing: 8 },
    possession: {},
    defense: {},
  },
};

const WBL_WEIGHTS: OutfieldMatrix = {
  left: {
    attack: { pace: 8, passing: 8, dribbling: 6, finishing: 4, strength: 2 },
    possession: { passing: 8, dribbling: 4, pace: 2 },
    defense: { defending: 12, positioning: 6, pace: 4, strength: 4 },
  },
  center: {
    attack: {},
    possession: { passing: 4, dribbling: 4 },
    defense: { defending: 4, positioning: 2, pace: 4, strength: 2 },
  },
  right: {
    attack: { passing: 8 },
    possession: {},
    defense: {},
  },
};

const WBR_WEIGHTS: OutfieldMatrix = {
  right: {
    attack: { pace: 8, passing: 8, dribbling: 6, finishing: 4, strength: 2 },
    possession: { passing: 8, dribbling: 4, pace: 2 },
    defense: { defending: 12, positioning: 6, pace: 4, strength: 4 },
  },
  center: {
    attack: {},
    possession: { passing: 4, dribbling: 4 },
    defense: { defending: 4, positioning: 2, pace: 4, strength: 2 },
  },
  left: {
    attack: { passing: 8 },
    possession: {},
    defense: {},
  },
};

/** Maps every canonical PitchSlot to its engine family weight matrix. */
const OUTFIELD_MATRIX_BY_SLOT: Record<Exclude<PitchSlot, 'GK'>, OutfieldMatrix> = {
  CF: CF_WEIGHTS,
  CFL: CF_WEIGHTS,
  CFR: CF_WEIGHTS,
  LW: LW_WEIGHTS,
  RW: RW_WEIGHTS,
  CAM: AM_WEIGHTS,
  CAML: AML_WEIGHTS,
  CAMR: AMR_WEIGHTS,
  LM: WML_WEIGHTS,
  RM: WMR_WEIGHTS,
  CM: CM_WEIGHTS,
  CML: CM_WEIGHTS,
  CMR: CM_WEIGHTS,
  DMF: DM_WEIGHTS,
  DMFL: DML_WEIGHTS,
  DMFR: DMR_WEIGHTS,
  LB: LB_WEIGHTS,
  RB: RB_WEIGHTS,
  LWB: WBL_WEIGHTS,
  RWB: WBR_WEIGHTS,
  CB: CB_WEIGHTS,
  CBL: CB_WEIGHTS,
  CBR: CB_WEIGHTS,
};

const FORM_MIN = 1.0;
const FORM_MAX = 5.99;
const FORM_FLOOR = 0.4;
const FORM_CURVE_A = 0.45;
const E_BASE_BONUS = 0.03;
const E_LIMIT_BONUS = 0.22;
const E_GROWTH_K = 100.0;

/**
 * Representative engine form (`1.0..5.99`) for each 1–8 display tier sent by
 * `PlayerPublicResDto.form`. Matches the band midpoints in
 * `libs/database/src/services/skill-tier.ts:getFormTierLevel`.
 */
const FORM_TIER_ENGINE_MIDPOINTS: readonly number[] = [
  1.3,  // tier 1: < 1.60
  1.92, // tier 2: 1.60..2.24
  2.57, // tier 3: 2.25..2.89
  3.2,  // tier 4: 2.90..3.49 (default)
  3.8,  // tier 5: 3.50..4.09
  4.37, // tier 6: 4.10..4.64
  4.92, // tier 7: 4.65..5.19
  5.6,  // tier 8: >= 5.20
];

function formTierToEngineForm(formTier: number): number {
  if (!Number.isFinite(formTier)) return FORM_TIER_ENGINE_MIDPOINTS[3];
  const idx = Math.max(1, Math.min(8, Math.round(formTier))) - 1;
  return FORM_TIER_ENGINE_MIDPOINTS[idx];
}

function fullStaminaMultiplier(formTier: number, experience: number): number {
  const safeForm = Math.max(
    FORM_MIN,
    Math.min(FORM_MAX, formTierToEngineForm(formTier)),
  );
  const span = FORM_MAX - FORM_MIN;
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
  const i = Math.floor(contribution / 1.25);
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

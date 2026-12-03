/**
 * Position Fit Rating System
 * 计算球员在特定位置的综合适配度评分 (0-100)
 *
 * 基于位置权重矩阵设计，每
 * 每个位置的权重总和为100（偏左/偏右位置如CBL/CBR除外）。
 * 可用权重单位: 2, 4, 6, 8, 12, 16
 */

import { SimulationPlayerAttributes } from '../types/simulation-player';

// ==========================================
// Type Definitions
// ==========================================

export interface LaneWeights {
    attack: Partial<SimulationPlayerAttributes>;
    possession: Partial<SimulationPlayerAttributes>;
    defense: Partial<SimulationPlayerAttributes>;
}

export interface PositionWeightMatrix {
    center: LaneWeights;
    left: LaneWeights;
    right: LaneWeights;
}

export interface GKWeightMatrix {
    saveRating: Partial<SimulationPlayerAttributes>;
}

export type PositionWeightsMap = {
    [key: string]: PositionWeightMatrix | GKWeightMatrix;
};

export interface PositionFitResult {
    position: string;
    fit: number; // 0-100
    label: string;
}

// ==========================================
// Position Labels
// ==========================================

export const POSITION_LABELS: Record<string, string> = {
    GK: 'Goalkeeper',
    CF: 'Center Forward',
    ST: 'Striker',
    // 3-slot centre-forward
    CFL: 'Center Forward (Left)',
    CFR: 'Center Forward (Right)',
    // Wide/edge forwards (replaces the old edge-CFL/CFR semantics)
    CF_LW: 'Center Forward (Left Wing)',
    CF_RW: 'Center Forward (Right Wing)',
    LW: 'Left Wing',
    RW: 'Right Wing',
    // Attacking midfielder. The 3-slot family (AML/AM/AMR) covers
    // both the legacy `AM`/`AML`/`AMR` 1-slot names and the previously
    // separate `CAM`/`CAML`/`CAMR` 3-slot family. The two used the same
    // weight tables (see POSITION_WEIGHTS below); the rename to AM/AML/AMR
    // keeps one name per slot key and drops the alias entries.
    AML: 'Left Attacking Mid',
    AM: 'Attacking Midfielder',
    AMR: 'Right Attacking Mid',
    LM: 'Left Midfielder',
    RM: 'Right Midfielder',
    CM: 'Central Midfielder',
    // 3-slot CM
    CML: 'Central Mid (Left)',
    CMR: 'Central Mid (Right)',
    // Defensive midfielder. The 3-slot family (DML/DM/DMR) likewise
    // supersedes the legacy `DM`/`DML`/`DMR` 1-slot names AND the
    // `CDM`/`DMF`/`DMFL`/`DMFR` 3-slot family — see POSITION_WEIGHTS.
    DML: 'Left Defensive Mid',
    DM: 'Defensive Midfielder',
    DMR: 'Right Defensive Mid',
    LB: 'Left Back',
    RB: 'Right Back',
    WB: 'Wing Back',
    LWB: 'Left Wing Back',
    WBR: 'Right Wing Back',
    RWB: 'Right Wing Back',
    // 3-slot CB
    CB: 'Center Back',
    CBL: 'Center Back (Left)',
    CBR: 'Center Back (Right)',
};

export {
  POSITION_KEYS,
  BENCH_KEYS,
  ALL_POSITION_KEYS,
  PositionKey,
  BenchKey,
  AllPositionKey,
  isPitchKey,
  isBenchKey,
  isAllPositionKey,
} from '../constants/position-keys.constants';

import { POSITION_KEYS as CANONICAL_KEYS_FOR_FIT_REPORT } from '../constants/position-keys.constants';

// ==========================================
// Position Weight Matrices
// ==========================================
// 权重总和: 每位置 = 100 (偏左/偏右位置除外)
// 可用权重: 2, 4, 6, 8, 12, 16

// ==========================================
// FORWARDS
// ==========================================

/**
 * CF - Center Forward (中间中锋 / 支点终结型)
 * Center: 56 + Left: 22 + Right: 22 = 100
 */
const CF_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { finishing: 18, positioning: 8, strength: 8, composure: 4, pace: 2, dribbling: 2 },
        possession: { passing: 2, dribbling: 4, strength: 4, composure: 2, positioning: 2 },
        defense: {}
    },
    left: {
        attack: { pace: 6, finishing: 6, dribbling: 2, positioning: 2 },
        possession: { passing: 4, composure: 2 },
        defense: {}
    },
    right: {
        attack: { pace: 6, finishing: 6, dribbling: 2, positioning: 2 },
        possession: { passing: 4, composure: 2 },
        defense: {}
    }
};

/**
 * CFL - Center Forward (Left) (偏左前锋)
 * Center: 52 + Left: 44 + Right: 4 = 100
 */
const CFL_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { finishing: 18, positioning: 8, strength: 6, composure: 4, pace: 2, dribbling: 2 },
        possession: { passing: 4, dribbling: 4, strength: 2, composure: 2 },
        defense: {}
    },
    left: {
        attack: { pace: 10, finishing: 10, dribbling: 6, positioning: 4, composure: 2 },
        possession: { passing: 6, dribbling: 4, composure: 2 },
        defense: {}
    },
    right: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

/**
 * CFR - Center Forward (Right) (偏右前锋)
 * Center: 52 + Right: 44 + Left: 4 = 100
 */
const CFR_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { finishing: 18, positioning: 8, strength: 6, composure: 4, pace: 2, dribbling: 2 },
        possession: { passing: 4, dribbling: 4, strength: 2, composure: 2 },
        defense: {}
    },
    right: {
        attack: { pace: 10, finishing: 10, dribbling: 6, positioning: 4, composure: 2 },
        possession: { passing: 6, dribbling: 4, composure: 2 },
        defense: {}
    },
    left: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

// ==========================================
// WINGS
// ==========================================

/**
 * LW - Left Wing (左边锋)
 * Left: 64 + Center: 32 + Right: 4 = 100
 */
const LW_WEIGHTS: PositionWeightMatrix = {
    left: {
        attack: { pace: 14, dribbling: 12, passing: 4, finishing: 4, positioning: 2, composure: 2, strength: 2 },
        possession: { dribbling: 6, pace: 4, passing: 6, composure: 2 },
        defense: { pace: 2, defending: 2, positioning: 2 }
    },
    center: {
        attack: { finishing: 8, dribbling: 6, pace: 4, positioning: 2, composure: 2 },
        possession: { dribbling: 4, passing: 4, pace: 2 },
        defense: {}
    },
    right: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

/**
 * RW - Right Wing (右边锋)
 * Right: 64 + Center: 32 + Left: 4 = 100
 */
const RW_WEIGHTS: PositionWeightMatrix = {
    right: {
        attack: { pace: 14, dribbling: 12, passing: 4, finishing: 4, positioning: 2, composure: 2, strength: 2 },
        possession: { dribbling: 6, pace: 4, passing: 6, composure: 2 },
        defense: { pace: 2, defending: 2, positioning: 2 }
    },
    center: {
        attack: { finishing: 8, dribbling: 6, pace: 4, positioning: 2, composure: 2 },
        possession: { dribbling: 4, passing: 4, pace: 2 },
        defense: {}
    },
    left: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

// ==========================================
// ATTACKING MIDFIELDERS
// ==========================================

/**
 * AM - Attacking Midfielder (中间前腰)
 * Center: 56 + Left: 22 + Right: 22 = 100
 */
const AM_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 8, dribbling: 8, finishing: 10, composure: 4, positioning: 2, pace: 2 },
        possession: { passing: 6, dribbling: 4, positioning: 2, composure: 2, strength: 2 },
        defense: { defending: 4, positioning: 2 }
    },
    left: {
        attack: { passing: 4, dribbling: 4, pace: 2, finishing: 2, composure: 2 },
        possession: { passing: 4, dribbling: 2, strength: 2 },
        defense: {}
    },
    right: {
        attack: { passing: 4, dribbling: 4, pace: 2, finishing: 2, composure: 2 },
        possession: { passing: 4, dribbling: 2, strength: 2 },
        defense: {}
    }
};

/**
 * AML - Attacking Midfielder (Left) (偏左前腰)
 * Center: 56 + Left: 40 + Right: 4 = 100
 */
const AML_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 8, dribbling: 8, finishing: 10, composure: 4, positioning: 2, pace: 2 },
        possession: { passing: 6, dribbling: 4, positioning: 2, composure: 2, strength: 2 },
        defense: { defending: 4, positioning: 2 }
    },
    left: {
        attack: { passing: 8, dribbling: 8, pace: 4, finishing: 2, composure: 4 },
        possession: { passing: 6, dribbling: 4, positioning: 2, strength: 2 },
        defense: {}
    },
    right: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

/**
 * AMR - Attacking Midfielder (Right) (偏右前腰)
 * Center: 56 + Right: 40 + Left: 4 = 100
 */
const AMR_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 8, dribbling: 8, finishing: 10, composure: 4, positioning: 2, pace: 2 },
        possession: { passing: 6, dribbling: 4, positioning: 2, composure: 2, strength: 2 },
        defense: { defending: 4, positioning: 2 }
    },
    right: {
        attack: { passing: 8, dribbling: 8, pace: 4, finishing: 2, composure: 4 },
        possession: { passing: 6, dribbling: 4, positioning: 2, strength: 2 },
        defense: {}
    },
    left: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

// ==========================================
// CENTRAL MIDFIELDERS
// ==========================================

/**
 * CM - Central Midfielder (中间中场)
 * Center: 52 + Left: 24 + Right: 24 = 100
 */
const CM_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 6, dribbling: 4, finishing: 4, composure: 2 },
        possession: { passing: 8, dribbling: 4, positioning: 4, composure: 4, strength: 2 },
        defense: { defending: 6, positioning: 4, pace: 2, strength: 2 }
    },
    left: {
        attack: { passing: 4, dribbling: 2 },
        possession: { passing: 4, dribbling: 2, positioning: 2, strength: 2 },
        defense: { defending: 4, positioning: 2, pace: 2 }
    },
    right: {
        attack: { passing: 4, dribbling: 2 },
        possession: { passing: 4, dribbling: 2, positioning: 2, strength: 2 },
        defense: { defending: 4, positioning: 2, pace: 2 }
    }
};

/**
 * CML - Central Midfielder (Left) (偏左中场)
 * Center: 44 + Left: 46 + Right: 10 = 100
 * Keeps identical per-attribute total weights to CM so player fit ratings stay invariant.
 */
const CML_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 4, dribbling: 4, finishing: 2, composure: 2 },
        possession: { passing: 8, dribbling: 4, positioning: 4, composure: 4, strength: 2 },
        defense: { defending: 4, positioning: 4, strength: 2 }
    },
    left: {
        attack: { passing: 8, dribbling: 4, finishing: 2 },
        possession: { passing: 6, dribbling: 4, positioning: 4, strength: 2 },
        defense: { defending: 8, positioning: 4, pace: 4 }
    },
    right: {
        attack: { passing: 2 },
        possession: { passing: 2, strength: 2 },
        defense: { defending: 2, pace: 2 }
    }
};

/**
 * CMR - Central Midfielder (Right) (偏右中场)
 * Center: 44 + Right: 46 + Left: 10 = 100
 */
const CMR_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 4, dribbling: 4, finishing: 2, composure: 2 },
        possession: { passing: 8, dribbling: 4, positioning: 4, composure: 4, strength: 2 },
        defense: { defending: 4, positioning: 4, strength: 2 }
    },
    right: {
        attack: { passing: 8, dribbling: 4, finishing: 2 },
        possession: { passing: 6, dribbling: 4, positioning: 4, strength: 2 },
        defense: { defending: 8, positioning: 4, pace: 4 }
    },
    left: {
        attack: { passing: 2 },
        possession: { passing: 2, strength: 2 },
        defense: { defending: 2, pace: 2 }
    }
};

// ==========================================
// DEFENSIVE MIDFIELDERS
// ==========================================

/**
 * DM - Defensive Midfielder (中间防守中场)
 * Center: 52 + Left: 24 + Right: 24 = 100
 */
const DM_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 4 },
        possession: { passing: 6, dribbling: 4, positioning: 2, composure: 2, pace: 2 },
        defense: { defending: 14, positioning: 4, strength: 8, composure: 4, pace: 2 }
    },
    left: {
        attack: { passing: 2 },
        possession: { passing: 4, dribbling: 2, positioning: 2 },
        defense: { defending: 6, positioning: 4, strength: 2, pace: 2 }
    },
    right: {
        attack: { passing: 2 },
        possession: { passing: 4, dribbling: 2, positioning: 2 },
        defense: { defending: 6, positioning: 4, strength: 2, pace: 2 }
    }
};

/**
 * DML - Defensive Midfielder (Left) (偏左防守中场)
 * Center: 52 + Left: 48 + Right: 0 = 100
 */
const DML_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 4 },
        possession: { passing: 6, dribbling: 4, positioning: 2, composure: 2, pace: 2 },
        defense: { defending: 14, positioning: 4, strength: 8, composure: 4, pace: 2 }
    },
    left: {
        attack: { passing: 4 },
        possession: { passing: 8, dribbling: 4, positioning: 4 },
        defense: { defending: 12, positioning: 8, strength: 4, pace: 4 }
    },
    right: {
        attack: {},
        possession: {},
        defense: {}
    }
};

/**
 * DMR - Defensive Midfielder (Right) (偏右防守中场)
 * Center: 52 + Right: 48 + Left: 0 = 100
 */
const DMR_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 4 },
        possession: { passing: 6, dribbling: 4, positioning: 2, composure: 2, pace: 2 },
        defense: { defending: 14, positioning: 4, strength: 8, composure: 4, pace: 2 }
    },
    right: {
        attack: { passing: 4 },
        possession: { passing: 8, dribbling: 4, positioning: 4 },
        defense: { defending: 12, positioning: 8, strength: 4, pace: 4 }
    },
    left: {
        attack: {},
        possession: {},
        defense: {}
    }
};

// ==========================================
// WIDE MIDFIELDERS
// ==========================================

/**
 * WML - Wide Midfielder (Left) (左中场 — 攻守均衡边路)
 * Left: 62 + Center: 34 + Right: 4 = 100
 */
const WML_WEIGHTS: PositionWeightMatrix = {
    left: {
        attack: { pace: 10, dribbling: 8, passing: 4, finishing: 2 },
        possession: { dribbling: 6, pace: 4, passing: 6, positioning: 2, composure: 2 },
        defense: { defending: 10, positioning: 4, pace: 4, strength: 2 }
    },
    center: {
        attack: { finishing: 4, dribbling: 4, pace: 2, passing: 4, composure: 2 },
        possession: { dribbling: 2, passing: 4, pace: 2, positioning: 6, strength: 2 },
        defense: {}
    },
    right: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

/**
 * WMR - Wide Midfielder (Right) (右中场 — 攻守均衡边路)
 * Right: 62 + Center: 34 + Left: 4 = 100
 */
const WMR_WEIGHTS: PositionWeightMatrix = {
    right: {
        attack: { pace: 10, dribbling: 8, passing: 4, finishing: 2 },
        possession: { dribbling: 6, pace: 4, passing: 6, positioning: 2, composure: 2 },
        defense: { defending: 10, positioning: 4, pace: 4, strength: 2 }
    },
    center: {
        attack: { finishing: 4, dribbling: 4, pace: 2, passing: 4, composure: 2 },
        possession: { dribbling: 2, passing: 4, pace: 2, positioning: 6, strength: 2 },
        defense: {}
    },
    left: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

// ==========================================
// DEFENDERS
// ==========================================

/**
 * CB - Center Back (居中中后卫)
 * Center: 56 + Left: 22 + Right: 22 = 100
 */
const CB_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 4 },
        possession: { passing: 4, dribbling: 4, composure: 4 },
        defense: { defending: 16, positioning: 8, strength: 10, pace: 4, composure: 2 }
    },
    left: {
        attack: {},
        possession: { passing: 2, composure: 2 },
        defense: { defending: 10, positioning: 4, strength: 2, pace: 2 }
    },
    right: {
        attack: {},
        possession: { passing: 2, composure: 2 },
        defense: { defending: 10, positioning: 4, strength: 2, pace: 2 }
    }
};

/**
 * CBL - Center Back (Left) (偏左中后卫)
 * Center: 44 + Left: 48 + Right: 8 = 100
 * Keeps identical per-attribute total weights to CB while shifting flank cover to the left.
 */
const CBL_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 2 },
        possession: { passing: 4, dribbling: 4, composure: 2 },
        defense: { defending: 14, positioning: 6, strength: 8, pace: 2, composure: 2 }
    },
    left: {
        attack: { passing: 2 },
        possession: { passing: 4, composure: 4 },
        defense: { defending: 20, positioning: 8, strength: 4, pace: 6 }
    },
    right: {
        attack: {},
        possession: { composure: 2 },
        defense: { defending: 2, positioning: 2, strength: 2 }
    }
};

/**
 * CBR - Center Back (Right) (偏右中后卫)
 * Center: 44 + Right: 48 + Left: 8 = 100
 */
const CBR_WEIGHTS: PositionWeightMatrix = {
    center: {
        attack: { passing: 2 },
        possession: { passing: 4, dribbling: 4, composure: 2 },
        defense: { defending: 14, positioning: 6, strength: 8, pace: 2, composure: 2 }
    },
    right: {
        attack: { passing: 2 },
        possession: { passing: 4, composure: 4 },
        defense: { defending: 20, positioning: 8, strength: 4, pace: 6 }
    },
    left: {
        attack: {},
        possession: { composure: 2 },
        defense: { defending: 2, positioning: 2, strength: 2 }
    }
};

/**
 * LB - Left Back (左后卫)
 * Left: 78 + Center: 18 + Right: 4 = 100
 */
const LB_WEIGHTS: PositionWeightMatrix = {
    left: {
        attack: { passing: 4, dribbling: 4, pace: 6, finishing: 2, composure: 2 },
        possession: { passing: 6, dribbling: 4, pace: 2, composure: 2 },
        defense: { defending: 20, positioning: 12, pace: 8, strength: 4, composure: 2 }
    },
    center: {
        attack: {},
        possession: { passing: 2, dribbling: 2 },
        defense: { defending: 8, positioning: 2, pace: 2, strength: 2 }
    },
    right: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

/**
 * RB - Right Back (右后卫)
 * Right: 78 + Center: 18 + Left: 4 = 100
 */
const RB_WEIGHTS: PositionWeightMatrix = {
    right: {
        attack: { passing: 4, dribbling: 4, pace: 6, finishing: 2, composure: 2 },
        possession: { passing: 6, dribbling: 4, pace: 2, composure: 2 },
        defense: { defending: 20, positioning: 12, pace: 8, strength: 4, composure: 2 }
    },
    center: {
        attack: {},
        possession: { passing: 2, dribbling: 2 },
        defense: { defending: 8, positioning: 2, pace: 2, strength: 2 }
    },
    left: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

/**
 * WBL - Wing Back (Left) (左翼卫)
 * Left: 74 + Center: 22 + Right: 4 = 100
 */
const WBL_WEIGHTS: PositionWeightMatrix = {
    left: {
        attack: { pace: 10, passing: 6, dribbling: 6, finishing: 4, strength: 2, composure: 2 },
        possession: { passing: 6, dribbling: 4, pace: 4, composure: 2 },
        defense: { defending: 14, positioning: 6, pace: 4, strength: 4 }
    },
    center: {
        attack: {},
        possession: { passing: 2, dribbling: 4, pace: 2, composure: 2 },
        defense: { defending: 6, positioning: 2, pace: 2, strength: 2 }
    },
    right: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

/**
 * WBR - Wing Back (Right) (右翼卫)
 * Right: 74 + Center: 22 + Left: 4 = 100
 */
const WBR_WEIGHTS: PositionWeightMatrix = {
    right: {
        attack: { pace: 10, passing: 6, dribbling: 6, finishing: 4, strength: 2, composure: 2 },
        possession: { passing: 6, dribbling: 4, pace: 4, composure: 2 },
        defense: { defending: 14, positioning: 6, pace: 4, strength: 4 }
    },
    center: {
        attack: {},
        possession: { passing: 2, dribbling: 4, pace: 2, composure: 2 },
        defense: { defending: 6, positioning: 2, pace: 2, strength: 2 }
    },
    left: {
        attack: { passing: 4 },
        possession: {},
        defense: {}
    }
};

// ==========================================
// GOALKEEPER
// ==========================================

/**
 * GK - Goalkeeper (守门员)
 *
 * Coefficient vector is now shared with the engine's
 * `calculateGKSaveRatingRaw` and the set-piece
 * `getGoalkeeperSetPieceRating` (all three live in
 * `constants/gk-rating.constants.ts`). Previously the
 * position-fit table used a *different* 5 / 3 / 2 vector with
 * only 3 attributes — that was the source of the
 * 'position-fit recommends a GK the engine rates 72%' bug.
 *
 * The 4 / 2.5 / 1.5 / 1 / 1 vector with all 5 attributes
 * produces a 0-100 fit where:
 *   - a player with all 5 attributes at the engine max (20)
 *     scores 100 (perfect fit)
 *   - a player with all 5 attributes at 0 scores 0
 *
 * `calculatePositionFit` below normalises the weighted sum
 * by `totalWeight × 20`, so the per-attribute weight shape
 * maps 1-to-1 onto the engine's `gkRawRating` shape.
 */
import { GK_RATING_COEFFICIENTS } from '../constants/gk-rating.constants';

const GK_WEIGHTS: GKWeightMatrix = {
    saveRating: {
        gk_reflexes: GK_RATING_COEFFICIENTS.gk_reflexes,
        gk_handling: GK_RATING_COEFFICIENTS.gk_handling,
        positioning: GK_RATING_COEFFICIENTS.positioning,
        gk_aerial: GK_RATING_COEFFICIENTS.gk_aerial,
        composure: GK_RATING_COEFFICIENTS.composure,
    }
};

// ==========================================
// Position Weights Export Map
// ==========================================

export const POSITION_WEIGHTS: PositionWeightsMap = {
    // Forwards
    'CF': CF_WEIGHTS,
    // 3-slot CF (left/center/right of the centre-forward line).
    'CFL': CFL_WEIGHTS,
    'CFR': CFR_WEIGHTS,
    'ST': CF_WEIGHTS,
    // Wide/edge forwards (renamed from the old `CFL`/`CFR` so the 3-slot
    // forwards above can take the canonical L/C/R keys). `CF_LW` sits
    // next to the left touchline, `CF_RW` next to the right.
    'CF_LW': CFL_WEIGHTS,
    'CF_RW': CFR_WEIGHTS,
    'LW': LW_WEIGHTS,
    'LW1': LW_WEIGHTS,
    'LW2': LW_WEIGHTS,
    'RW': RW_WEIGHTS,
    'RW1': RW_WEIGHTS,
    'RW2': RW_WEIGHTS,

    // Attacking Midfielders
    // The 3-slot family AM/AML/AMR uses three separate weight tables
    // (centre 56+22+22, left 56+40+4, right 56+4+40). The previously
    // separate CAM/CAML/CAMR family folded to the SAME tables, so the
    // rename to AM/AML/AMR drops those alias entries — `SLOT_KEY_NORMALIZER`
    // keeps the old names working at the engine boundary.
    'AM': AM_WEIGHTS,
    'AML': AML_WEIGHTS,
    'AMR': AMR_WEIGHTS,

    // Wide Midfielders
    'LM': WML_WEIGHTS,
    'LM1': WML_WEIGHTS,
    'LM2': WML_WEIGHTS,
    'RM': WMR_WEIGHTS,
    'RM1': WMR_WEIGHTS,
    'RM2': WMR_WEIGHTS,
    'WML': WML_WEIGHTS,
    'WMR': WMR_WEIGHTS,

    // Central Midfielders
    // 3-slot CM (left/center/right) with distinct lane distributions
    // (CM 52/24/24, CML 44/46/10, CMR 44/10/46) and identical per-skill totals.
    'CM': CM_WEIGHTS,
    'CML': CML_WEIGHTS,
    'CMR': CMR_WEIGHTS,

    // Defensive Midfielders
    // The 3-slot family DM/DML/DMR uses three separate weight tables
    // (centre 52+24+24, left 52+48+0, right 52+0+48). Same story as
    // AM above: CDM/DMF/DMFL/DMFR were alias entries that folded to
    // these tables, removed when the family collapsed to the shorter
    // DM/DML/DMR names. `SLOT_KEY_NORMALIZER` retains compatibility.
    'DM': DM_WEIGHTS,
    'DM1': DM_WEIGHTS,
    'DM2': DM_WEIGHTS,
    'DM3': DM_WEIGHTS,
    'DML': DML_WEIGHTS,
    'DMR': DMR_WEIGHTS,

    // Defenders
    'LB': LB_WEIGHTS,
    'LB1': LB_WEIGHTS,
    'RB': RB_WEIGHTS,
    'RB1': RB_WEIGHTS,
    'WB': WBL_WEIGHTS,
    'LWB': WBL_WEIGHTS,
    'WBR': WBR_WEIGHTS,
    'RWB': WBR_WEIGHTS,
    // 3-slot centre-back (left/center/right) with distinct flank cover
    // (CB 56/22/22, CBL 44/48/8, CBR 44/8/48) and identical per-skill totals.
    'CB': CB_WEIGHTS,
    'CBL': CBL_WEIGHTS,
    'CBR': CBR_WEIGHTS,

    // Goalkeeper
    'GK': GK_WEIGHTS,
    'GK1': GK_WEIGHTS,
};

// ==========================================
// Calculation Functions
// ==========================================

function getAttrValue(attrs: SimulationPlayerAttributes, attrName: string): number {
    const val = (attrs as any)[attrName];
    return typeof val === 'number' ? val : 0;
}

function computeWeightedSum(
    attrs: SimulationPlayerAttributes,
    weights: Partial<SimulationPlayerAttributes>
): number {
    let sum = 0;
    for (const [key, weight] of Object.entries(weights)) {
        if (typeof weight === 'number' && key !== 'abilities') {
            sum += getAttrValue(attrs, key) * weight;
        }
    }
    return sum;
}

/**
 * 计算某个 lane×phase 组合的权重总和
 */
function getPhaseWeightTotal(
    weights: Partial<SimulationPlayerAttributes>
): number {
    let total = 0;
    for (const [, weight] of Object.entries(weights)) {
        if (typeof weight === 'number') {
            total += weight;
        }
    }
    return total;
}

/**
 * 计算球员在特定位置的适配度评分 (0-100)
 *
 * 原理：
 * - 对每个 lane×phase 组合，计算 weightedSum = Σ(attrValue × weight)
 * - 所有组合的 weightedSum 相加得到 totalScore
 * - totalScore / (totalWeight × 20) × 100 = fit score
 * - 当所有属性=20时，fit score = 100
 */
export function calculatePositionFit(
    attrs: SimulationPlayerAttributes,
    positionKey: string
): number {
    const weights = POSITION_WEIGHTS[positionKey];
    if (!weights) return 0;

    if ('saveRating' in weights) {
        const gkWeights = weights as GKWeightMatrix;
        const totalWeight = getPhaseWeightTotal(gkWeights.saveRating);
        if (totalWeight === 0) return 0;
        const rawScore = computeWeightedSum(attrs, gkWeights.saveRating);
        // max rawScore = totalWeight × 20 (since skills go up to 20)
        return Math.round((rawScore / (totalWeight * 20)) * 100);
    }

    const posWeights = weights as PositionWeightMatrix;
    let totalScore = 0;
    let totalWeight = 0;

    const lanes = ['center', 'left', 'right'] as const;
    const phases = ['attack', 'possession', 'defense'] as const;

    for (const lane of lanes) {
        const laneData = posWeights[lane];
        if (!laneData) continue;
        for (const phase of phases) {
            const phaseWeights = laneData[phase];
            if (!phaseWeights || Object.keys(phaseWeights).length === 0) continue;
            totalScore += computeWeightedSum(attrs, phaseWeights);
            totalWeight += getPhaseWeightTotal(phaseWeights);
        }
    }

    if (totalWeight === 0) return 0;
    // max rawScore = totalWeight × 20 (since skills go up to 20)
    return Math.round((totalScore / (totalWeight * 20)) * 100);
}

/**
 * 获取球员在所有位置的适配度评分报告（按评分降序）
 */
export function getPositionFitReport(
    attrs: SimulationPlayerAttributes
): PositionFitResult[] {
    const results: PositionFitResult[] = [];

    for (const position of CANONICAL_KEYS_FOR_FIT_REPORT) {
        const fit = calculatePositionFit(attrs, position);
        results.push({
            position,
            fit,
            label: POSITION_LABELS[position] || position,
        });
    }

    return results.sort((a, b) => b.fit - a.fit);
}

/**
 * 获取球员的最佳位置
 */
export function getBestPosition(
    attrs: SimulationPlayerAttributes
): PositionFitResult {
    return getPositionFitReport(attrs)[0];
}

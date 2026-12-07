import type {
  GKTechnical,
  OutfieldTechnical,
  PlayerSkills,
} from "../entities/player.entity";

export enum TransactionType {
  // 收入
  TICKET_INCOME = "TICKET_INCOME",
  SPONSORSHIP = "SPONSORSHIP",
  TRANSFER_IN = "TRANSFER_IN",
  PRIZE_MONEY = "PRIZE_MONEY",
  OTHER_INCOME = "OTHER_INCOME",
  // 支出
  WAGES = "WAGES",
  STAFF_EXPENSES = "STAFF_EXPENSES",
  TRANSFER_OUT = "TRANSFER_OUT",
  OTHER_EXPENSE = "OTHER_EXPENSE",
  YOUTH_TEAM = "YOUTH_TEAM",
}

/**
 * Weekly league broadcast & commercial retainer by tier (at 10,000 fans, no Marketing Director).
 *
 * Sponsorship is intentionally anchored to league prestige (~80%) rather than fanbase
 * so supporters don't double-dip across both gate receipts and sponsorship.
 */
export const SPONSORSHIP_RETAINER = {
  1: 528_600,
  2: 386_400,
  3: 268_800,
  4: 164_600,
  5: 114_200,
} as const;

/** Mild logarithmic fanbase exposure weight (+10% per e-fold above 10k; ~+25-31% at cap). */
export const SPONSORSHIP_FAN_LOG_WEIGHT = 0.1;
export const SPONSORSHIP_FAN_BONUS_MIN = -0.15;
export const SPONSORSHIP_FAN_BONUS_MAX = 0.35;
export const SPONSORSHIP_FAN_REFERENCE = 10_000;
export const SPONSORSHIP_MIN_FANS = 1_000;

/** Marketing Director (`StaffRole.FINANCE_DIRECTOR`) gameplay constants (levels 1-5). */
export const MARKETING_DIRECTOR_MAX_LEVEL = 5;
/** +4% weekly sponsorship per level (up to +20% at level 5). */
export const MARKETING_DIRECTOR_SPONSOR_BONUS_PER_LEVEL = 0.04;
/** +20 fans recruited per semi-weekly fan settlement tick per level (+40/week/level). */
export const MARKETING_DIRECTOR_FANS_PER_TICK_PER_LEVEL = 20;

export const FINANCE_CONSTANTS = {
  // 赞助商联赛曝光底盘（周，1 万粉、无营销总监基准 — 见 calculateWeeklySponsorship）
  SPONSORSHIP_BASE: {
    1: SPONSORSHIP_RETAINER[1],
    2: SPONSORSHIP_RETAINER[2],
    3: SPONSORSHIP_RETAINER[3],
    4: SPONSORSHIP_RETAINER[4],
    5: SPONSORSHIP_RETAINER[5],
  },
  // 员工工资（周）
  STAFF_WAGE: { 1: 2000, 2: 4000, 3: 8000, 4: 15000, 5: 25000 },
  // 球场维护费（周/每座位）— 11周/季 = £66/座/季，空座真正形成成本压力
  STADIUM_MAINTENANCE_PER_SEAT: 6,
  // 青训运营（周）— 仅在球队拥有激活青训学院时按周扣除
  YOUTH_TEAM_COST: 25000,
  // 单座票面均价（每场比赛 × 联赛倍率）— 对齐 11 周 / 15 主场节奏
  TICKET_PRICE: 10,
} as const;

/**
 * Calculate weekly fixed sponsorship income (floored to whole hundreds).
 *
 * Formula:
 *   weekly = floorTo100(
 *     retainer[tier]
 *     * (1 + clamp(0.10 * ln(fans / 10,000), -0.15, 0.35))
 *     * (1 + 0.04 * marketingDirectorLevel)
 *   )
 *
 * Designed so:
 *   - League tier dominates (~80% of payout); fanbase adds only a gentle ~25-31%
 *     logarithmic spread to cap so supporters don't double-dip on both tickets & sponsors.
 *   - Marketing Director (`StaffRole.FINANCE_DIRECTOR`) adds +4%/level (+20% at Lv5),
 *     creating natural tier-by-tier ROI choices against the 5k/10k/20k/40k/80k salary curve.
 *   - Pure deterministic baseline ready for future multi-offer sponsor contracts.
 */
export function calculateWeeklySponsorship(
  tier: number,
  fanCount: number,
  marketingDirectorLevel: number = 0,
): number {
  const retainer =
    SPONSORSHIP_RETAINER[tier as keyof typeof SPONSORSHIP_RETAINER] ??
    SPONSORSHIP_RETAINER[5];
  const safeFans = Number.isFinite(fanCount)
    ? Math.max(SPONSORSHIP_MIN_FANS, fanCount)
    : SPONSORSHIP_MIN_FANS;
  const rawFanBonus =
    SPONSORSHIP_FAN_LOG_WEIGHT *
    Math.log(safeFans / SPONSORSHIP_FAN_REFERENCE);
  const fanBonus = Math.max(
    SPONSORSHIP_FAN_BONUS_MIN,
    Math.min(SPONSORSHIP_FAN_BONUS_MAX, rawFanBonus),
  );
  const safeMarketingLevel = Number.isFinite(marketingDirectorLevel)
    ? Math.max(
        0,
        Math.min(MARKETING_DIRECTOR_MAX_LEVEL, Math.floor(marketingDirectorLevel)),
      )
    : 0;
  const marketingMultiplier =
    1 + MARKETING_DIRECTOR_SPONSOR_BONUS_PER_LEVEL * safeMarketingLevel;
  const raw = retainer * (1 + fanBonus) * marketingMultiplier;
  return Math.floor(raw / 100) * 100;
}

/**
 * Hard debt floor for `finance.balance`.
 *
 * Mirrors the `finance_balance_floor` CHECK constraint added by migration
 * `1729600000000-AddFinanceBalanceFloor`. The constraint is the database
 * backstop; `FinanceService` pre-checks it so a user-facing write fails
 * with a 4xx instead of a raw `QueryFailedError` (500).
 *
 * Weekly settlement treats the floor as a spending limit rather than a
 * failure: income is always credited and expenses are capped so the club
 * lands exactly on the floor. Failing the whole settlement instead would
 * leave a bankrupt club stuck forever — every Monday's BullMQ retry would
 * re-attempt the same over-budget debit and roll the sponsorship back
 * with it.
 */
export const FINANCE_BALANCE_FLOOR = -1_000_000;

/**
 * 联赛排名奖金（赛季结束时发放）
 * 结构: { [tier]: { [position]: amount } }
 * Position 1=冠军, 2=亚军, 3-4=3-4名, 5-8=5-8名
 */
export const PRIZE_MONEY: { [tier: number]: { [position: number]: number } } = {
  // L1 (calibrated for 11-week season; meaningful honour/boost without funding permanent L1 hegemony)
  1: {
    1: 3500000,
    2: 2200000,
    3: 1200000,
    4: 1200000,
    5: 600000,
    6: 600000,
    7: 600000,
    8: 600000,
  },
  // L2
  2: {
    1: 2200000,
    2: 1400000,
    3: 750000,
    4: 750000,
    5: 380000,
    6: 380000,
    7: 380000,
    8: 380000,
  },
  // L3
  3: {
    1: 1400000,
    2: 850000,
    3: 480000,
    4: 480000,
    5: 240000,
    6: 240000,
    7: 240000,
    8: 240000,
  },
  // L4
  4: {
    1: 900000,
    2: 550000,
    3: 300000,
    4: 300000,
    5: 150000,
    6: 150000,
    7: 150000,
    8: 150000,
  },
  // L5+
  5: {
    1: 600000,
    2: 360000,
    3: 200000,
    4: 200000,
    5: 100000,
    6: 100000,
    7: 100000,
    8: 100000,
  },
};

/**
 * Skill wage weights — tightened so 4.75-power scaling keeps all outfield
 * positions within ~1.25× of each other at equal peak training levels
 * (instead of the legacy 3×–4.2× winger/GK vs CB distortion).
 */
export const SKILL_WAGE_WEIGHT: Record<string, number> = {
  // Outfield skills
  finishing: 1.12,
  defending: 1.05,
  dribbling: 1.08,
  passing: 1.05,
  positioning: 0.92,
  pace: 1.08,
  strength: 1.0,
  composure: 0.85,
};

export const GK_SKILL_WAGE_WEIGHT: Record<string, number> = {
  // Goalkeeper skills (aligned with outfield peak wages)
  gk_reflexes: 1.14,
  gk_handling: 1.1,
  gk_aerial: 1.1,
  gk_positioning: 1.0,
};

// Set piece skills do not contribute to regular wage calculation
// Instead, they provide a bonus: 0.5% per level above 6
export const SET_PIECE_SKILL_BONUS_PER_LEVEL = 0.005;
export const SET_PIECE_SKILLS = ["freeKicks", "penalties"];

/**
 * Fixed wage discount applied when a player plays for his mother club
 * (founding squad or academy graduate still at his original club).
 */
export const MOTHER_CLUB_WAGE_DISCOUNT = 0.1;

/**
 * Minimum weekly wage floor after any discount.
 */
export const MIN_PLAYER_WAGE = 2000;

/**
 * Player wages are quoted in whole hundreds and always rounded **down**
 * (5,475 -> 5,400), never up: a club should not be charged a wage the
 * squad page quietly rounded in its own favour.
 */
export function floorWageToHundreds(wage: number): number {
  return Math.floor(wage / 100) * 100;
}

/**
 * Apply the fixed mother-club wage discount (-10%), preserving the 2,000 floor
 * and whole-hundred rounding. Non-mother-club players return `baseWage` unchanged.
 */
export function applyMotherClubWageDiscount(
  baseWage: number,
  isMotherClub: boolean,
): number {
  if (!isMotherClub) {
    return baseWage;
  }
  const discounted = Math.round(baseWage * (1 - MOTHER_CLUB_WAGE_DISCOUNT));
  return Math.max(MIN_PLAYER_WAGE, floorWageToHundreds(discounted));
}

/**
 * Calculate player weekly wage based on weighted skills
 *
 * Formula: wage = (sum of (base + k * (skill * skillWageWeight)^n) for each skill >= 6) * (1 + bonus%)
 * where n = 4.75, k = 0.032, base = 180
 * Set piece skills (freeKicks, penalties) do not contribute to base calculation,
 * but provide 0.5% bonus per level above 6
 *
 * Minimum wage: 2000
 *
 * Reference values (at 29yo peak target: 3 primary skills 18, remaining 14):
 * - CB: ~143,700 · CM: ~152,800 · ST: ~162,000 · Winger: ~177,700 · GK: ~183,000
 */
export function calculatePlayerWage(
  skillValues: number[],
  skillKeys: string[],
): number {
  const regularPairs: { value: number; weight: number }[] = [];
  let setPieceBonus = 0;

  for (let i = 0; i < skillValues.length; i++) {
    const value = skillValues[i];
    const key = skillKeys[i] || "";

    if (SET_PIECE_SKILLS.includes(key)) {
      // Set piece skills: no regular contribution, but +0.5% per level above 6
      if (value > 6) {
        setPieceBonus += (value - 6) * SET_PIECE_SKILL_BONUS_PER_LEVEL;
      }
    } else if (value >= 6) {
      // Regular skills
      const weight = GK_SKILL_WAGE_WEIGHT[key] ?? SKILL_WAGE_WEIGHT[key] ?? 1.0;
      regularPairs.push({ value, weight });
    }
  }

  if (regularPairs.length === 0 && setPieceBonus === 0) {
    return 2000;
  }

  const n = 4.75;
  const k = 0.032;
  const base = 180;

  // Calculate base wage from regular skills
  let total = 0;
  if (regularPairs.length > 0) {
    total = regularPairs.reduce((sum, pair) => {
      return sum + base + k * Math.pow(pair.value * pair.weight, n);
    }, 0);
  }

  // Apply set piece bonus multiplier
  const multiplier = 1 + setPieceBonus;
  const finalWage = total * multiplier;

  return Math.max(2000, floorWageToHundreds(finalWage));
}

/**
 * Extract `(values, keys)` pairs from a structured `PlayerSkills` JSONB payload
 * for `calculatePlayerWage`. Single source of truth shared by squad generation,
 * academy promotion, manual player creation, and birthday wage recalculation.
 */
export function extractPlayerWageSkills(
  currentSkills: Partial<PlayerSkills> | null | undefined,
  isGoalkeeper?: boolean,
): { values: number[]; keys: string[] } {
  const values: number[] = [];
  const keys: string[] = [];

  if (!currentSkills) {
    return { values, keys };
  }

  const physical = currentSkills.physical;
  if (physical) {
    values.push(physical.pace ?? 0, physical.strength ?? 0);
    keys.push("pace", "strength");
  }

  const technical = currentSkills.technical as
    | (Partial<OutfieldTechnical> & Partial<GKTechnical>)
    | undefined;
  const gk =
    isGoalkeeper ?? (technical !== undefined && "reflexes" in technical);

  if (technical) {
    if (gk) {
      values.push(
        technical.reflexes ?? 0,
        technical.handling ?? 0,
        technical.aerial ?? 0,
      );
      keys.push("gk_reflexes", "gk_handling", "gk_aerial");
    } else {
      values.push(
        technical.finishing ?? 0,
        technical.passing ?? 0,
        technical.dribbling ?? 0,
        technical.defending ?? 0,
      );
      keys.push("finishing", "passing", "dribbling", "defending");
    }
  }

  const mental = currentSkills.mental;
  if (mental) {
    values.push(mental.positioning ?? 0, mental.composure ?? 0);
    keys.push(gk ? "gk_positioning" : "positioning", "composure");
  }

  const setPieces = currentSkills.setPieces;
  if (setPieces) {
    values.push(setPieces.freeKicks ?? 0, setPieces.penalties ?? 0);
    keys.push("freeKicks", "penalties");
  }

  return { values, keys };
}

/**
 * Calculate player weekly wage directly from a `PlayerSkills` object.
 * When `opts.isMotherClub` is true, applies the fixed -10% mother-club discount.
 */
export function calculatePlayerWageFromSkills(
  currentSkills: Partial<PlayerSkills> | null | undefined,
  isGoalkeeper?: boolean,
  opts?: { isMotherClub?: boolean },
): number {
  const { values, keys } = extractPlayerWageSkills(currentSkills, isGoalkeeper);
  const baseWage = calculatePlayerWage(values, keys);
  return applyMotherClubWageDiscount(baseWage, Boolean(opts?.isMotherClub));
}

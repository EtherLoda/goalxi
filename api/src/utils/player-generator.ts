// ============== 球员技能键常量 ==============

import {
  currentGameDay,
  derivePotentialLevel,
  GAME_SETTINGS,
  rollSpecialty,
  SENIOR_POTENTIAL_BANDS,
  calculatePotentialAbility as sharedCalculatePotentialAbility,
  PlayerSkills as SharedPlayerSkills,
  SpecialtyTier,
} from '@goalxi/database';

/** 外场球员技能键 (10个) */
export const OUTFIELD_SKILL_KEYS = [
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

/** 守门员技能键 (9个) */
export const GK_SKILL_KEYS = [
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

// ============== 类型定义 ==============

/**
 * Alias of the canonical shape in `@goalxi/database`.
 *
 * This used to be a local interface whose `technical` was
 * `Record<string, number>` — looser than the entity's
 * `OutfieldTechnical | GKTechnical`. That difference is why the shared
 * `calculatePotentialAbility` could not be called from here without a
 * cast, and a cast is exactly where a shape drift hides.
 */
export type PlayerSkills = SharedPlayerSkills;

export interface GeneratedPlayerData {
  name: string;
  createdDay: number;
  nationality: string;
  isGoalkeeper: boolean;
  position: string;
  currentSkills: PlayerSkills;
  potentialSkills: PlayerSkills;
  potentialAbility: number;
  /** 0-20 potential level (top-4 potential skills, skill scale). */
  potentialLevel: number;
  /**
   * v2 core specialty — null for the 50% of players who have no
   * specialty. Replaces the legacy v1 `abilities` field. See
   * `docs/specialty-v2-design.md` §1.2 for the 5/15/30/50 roll.
   */
  coreSpecialty?: string | null;
  coreSpecialtyTier?: SpecialtyTier;
  /**
   * Legacy v1 single-ability list. Kept in the generated shape so
   * downstream callers that haven't migrated yet still see the old
   * field; the migration script (P7) overwrites this with the
   * mapped active code. Once the FE is fully on v2 we can drop this.
   */
  abilities?: string[];
}

// ============== 工具函数 ==============

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Box-Muller变换生成正态分布随机数
 */
function gaussianRandom(mean: number, stdDev: number): number {
  let u = 0,
    v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  return mean + z * stdDev;
}

/**
 * 随机选择数组中的一个元素
 */
function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

// ============== 位置影响力配置 ==============

type SkillImpact = 'high' | 'medium' | 'low';

/** 位置影响力技能分类 */
const POSITION_SKILL_IMPACT: Record<string, Record<SkillImpact, string[]>> = {
  ST: {
    high: ['finishing', 'positioning', 'pace'],
    medium: ['strength', 'composure', 'dribbling'],
    low: ['passing', 'defending'],
  },
  CF: {
    high: ['finishing', 'positioning', 'strength'],
    medium: ['pace', 'composure', 'dribbling'],
    low: ['passing', 'defending'],
  },
  LW: {
    high: ['pace', 'dribbling', 'finishing'],
    medium: ['passing', 'strength'],
    low: ['defending', 'composure'],
  },
  RW: {
    high: ['pace', 'dribbling', 'finishing'],
    medium: ['passing', 'strength'],
    low: ['defending', 'composure'],
  },
  AM: {
    high: ['dribbling', 'passing', 'finishing'],
    medium: ['positioning', 'pace'],
    low: ['defending', 'strength', 'composure'],
  },
  CM: {
    high: ['passing', 'dribbling', 'positioning'],
    medium: ['composure', 'defending', 'strength'],
    low: ['finishing', 'pace'],
  },
  DM: {
    high: ['defending', 'positioning', 'passing'],
    medium: ['dribbling', 'composure', 'strength'],
    low: ['finishing', 'pace'],
  },
  LB: {
    high: ['defending', 'positioning', 'pace'],
    medium: ['strength', 'composure', 'passing'],
    low: ['finishing', 'dribbling'],
  },
  RB: {
    high: ['defending', 'positioning', 'pace'],
    medium: ['strength', 'composure', 'passing'],
    low: ['finishing', 'dribbling'],
  },
  CB: {
    high: ['defending', 'positioning', 'strength'],
    medium: ['pace', 'composure'],
    low: ['dribbling', 'passing', 'finishing'],
  },
  GK: {
    high: ['reflexes', 'handling'],
    medium: ['aerial', 'positioning', 'composure'],
    low: ['pace', 'strength'],
  },
};

// ============== Tier 定义 ==============

/**
 * 球员 Tier (10级)
 * PA 范围: 0-100, 每级 8 点
 *   Tier 1 (Legend): 93-100
 *   Tier 2 (World Class): 85-92
 *   Tier 3 (Superstar): 77-84
 *   Tier 4 (Star): 69-76
 *   Tier 5 (Regular): 61-68
 *   Tier 6 (Rotation): 53-60
 *   Tier 7 (Backup): 45-52
 *   Tier 8 (Prospect): 37-44
 *   Tier 9 (Fringe): 29-36
 *   Tier 10 (Amateur): 0-28
 */
export enum PlayerTier {
  LEGEND = 1,
  WORLD_CLASS = 2,
  SUPERSTAR = 3,
  STAR = 4,
  REGULAR = 5,
  ROTATION = 6,
  BACKUP = 7,
  PROSPECT = 8,
  FRINGE = 9,
  AMATEUR = 10,
}

/**
 * Generation tables, derived from `SENIOR_POTENTIAL_BANDS` in
 * `@goalxi/database` (plan C) so the senior scout and this generator draw
 * from one distribution. Band names match `PlayerTier` keys.
 */
const BAND_BY_TIER = new Map<PlayerTier, (typeof SENIOR_POTENTIAL_BANDS)[number]>(
  SENIOR_POTENTIAL_BANDS.map((b) => [
    PlayerTier[b.name as keyof typeof PlayerTier],
    b,
  ]),
);

/** Tier 对应的技能均值 (用于生成球员时) */
const TIER_MEANS = Object.fromEntries(
  [...BAND_BY_TIER].map(([t, b]) => [t, b.mean]),
) as Record<PlayerTier, number>;

/** Tier 对应的技能中低影响系数 */
const TIER_IMPACT = Object.fromEntries(
  [...BAND_BY_TIER].map(([t, b]) => [t, { medium: b.medium, low: b.low }]),
) as Record<PlayerTier, { medium: number; low: number }>;

/** Draw weights (sum 100) for each generation band. */
export const TIER_DRAW_WEIGHTS: ReadonlyArray<readonly [PlayerTier, number]> =
  [...BAND_BY_TIER].map(([t, b]) => [t, b.weight] as const);

/**
 * 随机选择 Tier (用于生成球员时)
 */
function randomTier(random: () => number = Math.random): PlayerTier {
  const total = TIER_DRAW_WEIGHTS.reduce((sum, [, w]) => sum + w, 0);
  let roll = random() * total;
  for (const [tier, weight] of TIER_DRAW_WEIGHTS) {
    roll -= weight;
    if (roll < 0) return tier;
  }
  return TIER_DRAW_WEIGHTS[TIER_DRAW_WEIGHTS.length - 1][0];
}

/** 外场位置列表 */
const OUTFIELD_POSITIONS = [
  'ST',
  'CF',
  'LW',
  'RW',
  'AM',
  'CM',
  'DM',
  'LB',
  'RB',
  'CB',
];

// ============== PA 计算函数 ==============

/**
 * 根据潜力技能计算潜力能力值 (PA)
 * 公式: PA = (Σ physical + Σ technical) × 1 + Σ mental × 0.4 + Σ setPieces × 0.1
 *
 * 外场球员 (10技能): max = 6×20 + 2×20×0.4 + 2×20×0.1 = 140, 归一化系数 = 100/140 ≈ 0.714
 * 守门员 (9技能): max = 5×20 + 2×20×0.4 + 2×20×0.1 = 120, 归一化系数 = 100/120 ≈ 0.833
 */
export function calculatePotentialAbility(
  potentialSkills: PlayerSkills,
  isGoalkeeper: boolean,
): number {
  // Delegates to the shared implementation. This used to be a third
  // copy with its own `maxRaw` and its own clamp, and the two other
  // copies omitted the goalkeeper branch entirely — capping every
  // keeper at PA 86. One implementation, one ceiling table.
  return sharedCalculatePotentialAbility(potentialSkills, isGoalkeeper);
}

/**
 * 根据 PA 确定 Tier — the inverse of `randomTier()` for callers that want to
 * report the generation band. Thresholds are the midpoints between
 * neighbouring `TIER_MEANS` on the new PA scale (top-4 average / 20 × 100).
 */
export function determineTier(pa: number): PlayerTier {
  const level = (pa / 100) * 20;
  if (level >= 17.8) return PlayerTier.LEGEND;
  if (level >= 16.3) return PlayerTier.WORLD_CLASS;
  if (level >= 15.3) return PlayerTier.SUPERSTAR;
  if (level >= 13.8) return PlayerTier.STAR;
  if (level >= 12.3) return PlayerTier.REGULAR;
  if (level >= 11.3) return PlayerTier.ROTATION;
  if (level >= 9.8) return PlayerTier.BACKUP;
  if (level >= 7.8) return PlayerTier.PROSPECT;
  if (level >= 5.8) return PlayerTier.FRINGE;
  return PlayerTier.AMATEUR;
}

// ============== 球员生成函数 ==============

/**
 * 生成随机生日（基于年龄）
 */
function randomBirthdayForAge(age: number): Date {
  const now = new Date();
  const yearAgo = new Date(
    now.getFullYear() - age,
    now.getMonth(),
    now.getDate(),
  );
  const offset = Math.floor(Math.random() * 365) * 24 * 60 * 60 * 1000;
  return new Date(yearAgo.getTime() - offset);
}

/**
 * v2 specialty generation now lives in `@goalxi/database`'s
 * `rollSpecialty()` (5/15/30/50 distribution, position-agnostic,
 * 12 active codes). The old v1 `YOUTH_ABILITIES` pool is gone — the
 * migration script (P7) handles mapping old v1 codes to v2 codes
 * one time only, then this entry-point always uses the v2 path.
 */

/**
 * 生成球员数据（公共函数）
 * - PA 由技能计算得出，不再随机生成
 * - 位置决定技能分布的高/中/低影响力
 */
export function generatePlayerData(options?: {
  isGoalkeeper?: boolean;
  nationality?: string;
  firstName?: string;
  lastName?: string;
  age?: number;
  position?: string;
}): GeneratedPlayerData {
  // 确定是否守门员
  const isGoalkeeper = options?.isGoalkeeper ?? Math.random() < 0.1;

  // 获取或生成位置
  let position: string;
  if (options?.position) {
    position = options.position;
  } else {
    position = isGoalkeeper ? 'GK' : pickRandom(OUTFIELD_POSITIONS);
  }

  // 位置影响力
  const impact = POSITION_SKILL_IMPACT[position];
  const keys = isGoalkeeper ? GK_SKILL_KEYS : OUTFIELD_SKILL_KEYS;

  // 随机选择 Tier
  const targetTier = randomTier();
  const coeffs = TIER_IMPACT[targetTier];
  const tierMean = TIER_MEANS[targetTier];

  // 生成潜力技能
  const potential: Record<string, number> = {};
  keys.forEach((k) => {
    let mean: number;
    if (impact.low.includes(k)) {
      mean = tierMean * coeffs.low;
    } else if (impact.high.includes(k)) {
      mean = tierMean;
    } else {
      mean = tierMean * coeffs.medium;
    }
    potential[k] = clamp(gaussianRandom(mean, 2), 1, 20);
  });

  // 构建潜力技能对象
  const potentialSkills: PlayerSkills = {
    physical: { pace: potential['pace'], strength: potential['strength'] },
    technical: isGoalkeeper
      ? {
          reflexes: potential['reflexes'],
          handling: potential['handling'],
          aerial: potential['aerial'],
        }
      : {
          finishing: potential['finishing'],
          passing: potential['passing'],
          dribbling: potential['dribbling'],
          defending: potential['defending'],
        },
    mental: {
      positioning: potential['positioning'],
      composure: potential['composure'],
    },
    setPieces: {
      freeKicks: potential['freeKicks'],
      penalties: potential['penalties'],
    },
  };

  // 计算 PA
  const potentialAbility = calculatePotentialAbility(
    potentialSkills,
    isGoalkeeper,
  );


  // 当前技能：基于 PA 的 50-80% 范围内
  const currentRatio = 0.5 + Math.random() * 0.3; // 50%-80% of potential
  const currentAvg = (potentialAbility / 100) * 20 * currentRatio;

  const current: Record<string, number> = {};
  keys.forEach((k) => {
    const curVal = clamp(gaussianRandom(currentAvg, 1.5), 1, potential[k]);
    current[k] = parseFloat(curVal.toFixed(2));
  });

  // 构建当前技能对象
  const currentSkills: PlayerSkills = {
    physical: { pace: current['pace'], strength: current['strength'] },
    technical: isGoalkeeper
      ? {
          reflexes: current['reflexes'],
          handling: current['handling'],
          aerial: current['aerial'],
        }
      : {
          finishing: current['finishing'],
          passing: current['passing'],
          dribbling: current['dribbling'],
          defending: current['defending'],
        },
    mental: {
      positioning: current['positioning'],
      composure: current['composure'],
    },
    setPieces: {
      freeKicks: current['freeKicks'],
      penalties: current['penalties'],
    },
  };

  // 30% chance of having an ability
  // v2 specialty — single roll decides (a) whether the player has
  // any specialty at all (50% No) and (b) which code + tier. Tier is
  // independent of attributes (random 5/15/30 distribution).
  // v2.4+ is position-aware: GK rolls from the 2-code GK pool,
  // outfield from the 10-code outfield pool (disjoint).
  const specialtyRoll = rollSpecialty(undefined, isGoalkeeper);
  const coreSpecialty = specialtyRoll?.code ?? null;
  const coreSpecialtyTier = specialtyRoll?.tier;

  // Legacy v1 single-ability — kept for backwards compat so the
  // migration script can map old rows. Once the FE is fully on v2
  // this can be dropped.
  const abilities = coreSpecialty ? [coreSpecialty] : undefined;

  // 名字
  const nationality = options?.nationality ?? 'England';
  const firstName = options?.firstName ?? 'John';
  const lastName = options?.lastName ?? 'Doe';

  // 年龄
  const age = options?.age ?? 15 + Math.floor(Math.random() * 2); // 15 or 16
  // `DAYS_PER_YEAR`, not a literal: this used to be `age * 112 + rand(112)`,
  // which after the season was compressed to 11 weeks created a "15-year-old"
  // with 1680+ days alive — i.e. one who reads as 21.
  const yearDays = GAME_SETTINGS.DAYS_PER_YEAR;
  const birthday = age * yearDays + Math.floor(Math.random() * yearDays);
  const createdDay = currentGameDay(new Date()) - birthday;

  return {
    name: `${firstName} ${lastName}`,
    createdDay,
    nationality,
    isGoalkeeper,
    position,
    currentSkills,
    potentialSkills,
    potentialAbility,
    potentialLevel: derivePotentialLevel(potentialSkills),
    coreSpecialty,
    coreSpecialtyTier,
    abilities,
  };
}

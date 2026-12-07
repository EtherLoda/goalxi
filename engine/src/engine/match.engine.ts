import { Team } from './classes/Team';
import {
  Lane,
  TacticalPlayer,
  TacticalInstruction,
  ScoreStatus,
  EventCondition,
  AttackType,
  ShotType,
  TeamSnapshot,
} from './types/simulation.types';
// (Lane is already imported above)
import { AttributeCalculator } from './utils/attribute-calculator';
import { ConditionSystem } from './systems/condition.system';
import { InjurySystem, InjuryEventData } from './systems/injury.system';
import { Player } from '../types/player.types';
import { BenchConfig, calculatePositionFit } from '@goalxi/database';
import { SpecialtyV3Budget } from './systems/specialty-v3.budget';
import {
  OVERRIDE_DELTAS,
  getActiveSpecialty,
  getPhysicalBeastInjuryMultiplier,
  getRoleFit,
  getTierTriggerWeight,
  getWeatherGlobalNegMult,
  resolveRoleGroup,
  resolveSlotLane,
  scaleOverrideDelta,
} from './systems/specialty-v3.config';
import {
  findComboPartner,
  findCounterSpecialist,
  pickNegativeCandidate,
  pickProactiveCandidate,
  resolveWithCounterfactual,
} from './systems/specialty-v3.resolver';
import { SpecialtyAttributionRecorder } from './systems/specialty.attribution';
import { LoggerService } from '@nestjs/common';
import { GAME_SETTINGS, MatchPhase, SpecialtyContribution } from '@goalxi/database';
import { resolveDuel as resolveDuelPure, duelProbability } from './duel';
import { resolveTeamTacticStyle } from './tactics/team-tactics';
import {
  generateWeatherAnnouncementEvent,
  generateAttendanceAnnouncementEvent,
  generatePlayerIntroductionEvent,
  generateTacticsAnnouncementEvent,
} from './event.generator';
import {
  TacticsConfig,
  PitchWidth,
  DefensiveLine,
} from './types/tactics-config';
import {
  WIDTH_MODIFIERS,
  DEFENSIVE_LINE_MODIFIERS,
  DEFAULT_TACTICS,
} from './tactics/tactics-presets';

// ---------- Ability Helper ----------
// The v1 `hasAbility(player, 'XXX')` helper has been removed. All
// v2 specialty lookups go through `getEventMultiplier` and the
// named helpers in `./systems/specialty.system` — see
// `docs/specialty-v2-design.md` for the event-keyed hook table.

// Team-level team-max-style helper was replaced in v2.4 by two
// decision/strength-class helpers in `specialty.system.ts`:
//   - `teamSampledEventMultiplier` (decision class: weighted pick 1)
//   - `teamProductEventMultiplier` (strength class: capped product)
// The previous `teamMaxEventMultiplier` (max-of-per-player) and
// `teamMaxEventCached` (per-keyMoment memoized wrapper) are gone;
// their call sites have been migrated to the new helpers above.

// 三条路的进攻方式分布配置（平均值 ≈ 1.0）
// 索引顺序: 0=传中, 1=短传, 2=直塞, 3=突破, 4=远射
const WEATHER_ATTACK_WEIGHTS: Record<string, number[]> = {
  sunny: [1.05, 0.95, 1.0, 1.1, 1.1],
  cloudy: [1.0, 1.0, 1.0, 1.0, 1.0],
  rainy: [0.9, 0.95, 0.85, 1.15, 0.8],
  windy: [1.2, 0.95, 1.0, 1.0, 1.25],
  foggy: [0.9, 0.9, 0.6, 1.05, 0.7],
  snowy: [1.15, 0.9, 0.8, 0.9, 0.75],
};

// 三条路的进攻方式分布配置（balanced模式）
// 索引顺序: 0=传中, 1=短传, 2=直塞, 3=突破, 4=远射
const LANE_ATTACK_DISTRIBUTION: Record<string, number[]> = {
  left: [25, 30, 10, 30, 5], // 边路：短传/带球为主，传中次之
  right: [25, 30, 10, 30, 5], // 边路：短传/带球为主，传中次之
  center: [5, 45, 15, 25, 10], // 中路：短传为主
};

// 射门类型配置 & 对抗概率曲线（方案 C：sinh 光滑凸 Logit）
// baseline 是对等双方射门时进球概率（GK 评分与射门员相当时）
// 不同射门类型有显著差异，反映真实足球规律
/**
 * 同族共享曲线形状（sensitivity = r=1 对数赔率斜率，convexity = 大差距凸性加速）。
 * 同一组 (sensitivity, convexity) 下，不同事件仅通过 `baseline` 平行平移，
 * 数学上保证在全比值域内严格保序、绝不交叉且斜率永远为正。
 */
export const CONTEST_DUEL_CURVE = {
  baseline: 0.5,
  sensitivity: 1.48,
  convexity: 2.0,
} as const;

export const SHOT_DUEL_CURVE = {
  sensitivity: 1.0,
  convexity: 1.0,
} as const;

/**
 * 定位球（非点球）共享曲线：归一化攻守权重后（均势 r=1.0），sensitivity=1.05
 * 让定位球专家与非专精球员拉开明显差距（如直接任意球 5→18 级从 ~17% 提到 ~34%）。
 */
export const SET_PIECE_DUEL_CURVE = {
  sensitivity: 1.05,
  convexity: 0.8,
} as const;

/**
 * 射门对决配置。
 *
 * `baseline` = 攻守评分相等时的进球概率（对等点）。曲线陡峭度与凸性由
 * `SHOT_DUEL_CURVE` 统一提供，确保 5 种射门在全比值域严格保序：
 *   ONE_ON_ONE > REBOUND > HEADER > NORMAL > LONG_SHOT
 *
 * baseline 是「每场关键时刻密度」的倒数刻度：引擎每半场烘焙
 * `MOMENTS_COUNT` 个关键时刻（2026-10-16 起上下半场各自按本半场区间
 * 烘焙，此前两半都按 1-90 烘焙导致实际只发生一半），事件数翻倍后
 * 若 baseline 不变，进球数也会翻倍。所以 2026-10-16 把全部 baseline
 * 减半，把场均进球守在 2.5-3 球，同时把单次射门转化率从约 40-50%
 * 拉回足球量级的 20% 附近。**改动关键时刻密度时必须同步核对这张表。**
 */
export const SHOT_TYPE_CONFIG: Record<ShotType, { baseline: number }> = {
  [ShotType.ONE_ON_ONE]: { baseline: 0.39 }, // 1v1 面对门将
  [ShotType.HEADER]: { baseline: 0.29 }, // 头球靠位置争顶
  [ShotType.NORMAL]: { baseline: 0.26 }, // 禁区内常规抽射
  [ShotType.REBOUND]: { baseline: 0.31 }, // 补射（门前近距离）
  [ShotType.LONG_SHOT]: { baseline: 0.17 }, // 远射
};

/**
 * 防线覆盖度（区域防守人数）配置。
 * 仅看防守方在场后防人数结构，与球员数值高低解耦（避免强队打弱队二次碾压）：
 * - 纯后卫（CB/CBL/CBR/LB/RB 等）每人计 1.0；
 * - 翼卫（LWB/RWB/WBL/WBR/WB）每人计 0.75；
 * - 后腰（DM/DML/DMR 等）每人计 0.25；
 * - 覆盖度 >= 3.0（所有常规 3/4/5 后卫阵型）完全 0 惩罚；
 * - 覆盖度 < 3.0 时按缺口 `deficit = 3.0 - coverage`（0.25 ~ 3.0）：
 *   - 造越位效率按 `coverage / 3.0` 缩放；
 *   - 非单刀射门升级为 `ONE_ON_ONE` 概率 = `deficit * 0.10`（0 后卫最多 +30%）；
 *   - 射门评分 `rawShootRating` 放大 = `1 + deficit * 0.125`（0 后卫最多 +37.5%）。
 */
export const BACKLINE_COVERAGE_CONFIG = {
  minSafeCoverage: 3.0,
  defenderWeight: 1.0,
  wingBackWeight: 0.75,
  dmWeight: 0.25,
  oneOnOneUpgradePerDeficit: 0.1,
  shotRatingBonusPerDeficit: 0.125,
} as const;

/**
 * 推进失败 → 转换反击配置（方案 A）。
 * 当防守方成功拦截对方推进（`!pushSuccess`）时，按本队战术反击倾向与对方后防人数缺口
 * 判定是否立刻打成转换反击（高位防线本身的风险已体现在 `interceptCounterBonus` 的反击质量中，
 * 不在此处重复叠加，避免误伤正经 4 后卫的传控 / 高位逼抢流派）。
 */
export const TRANSITION_COUNTER_CONFIG = {
  baseChance: 0.17,
  deficitBonusPerPoint: 0.09,
  maxChance: 0.45,
} as const;

const BACKLINE_DEFENDER_SLOTS = new Set([
  'LB',
  'LB1',
  'RB',
  'RB1',
  'CB',
  'CBL',
  'CBR',
  'CD',
  'CDL',
  'CDR',
]);

const BACKLINE_WINGBACK_SLOTS = new Set([
  'LWB',
  'RWB',
  'WBL',
  'WBR',
  'WB',
]);

const BACKLINE_DM_SLOTS = new Set([
  'DM',
  'DM1',
  'DM2',
  'DM3',
  'DML',
  'DMR',
  'DMF',
  'DMFL',
  'DMFR',
  'CDM',
]);

export function calculateBacklineCoverage(team: Team): number {
  let coverage = 0;
  for (const tp of team.players) {
    if (tp.isSentOff) continue;
    const key = tp.positionKey;
    if (BACKLINE_DEFENDER_SLOTS.has(key)) {
      coverage += BACKLINE_COVERAGE_CONFIG.defenderWeight;
    } else if (BACKLINE_WINGBACK_SLOTS.has(key)) {
      coverage += BACKLINE_COVERAGE_CONFIG.wingBackWeight;
    } else if (BACKLINE_DM_SLOTS.has(key)) {
      coverage += BACKLINE_COVERAGE_CONFIG.dmWeight;
    }
  }
  return coverage;
}

/**
 * 引擎里所有 `duelProbability` 调用点的参数表（射门类除外 ——
 * 射门按 `SHOT_TYPE_CONFIG[shotType].baseline` + `SHOT_DUEL_CURVE` 取值）。
 *
 * 集中在一处的两个原因：
 *  1. 让「斜率严格为正 / 同族绝不交叉」成为可被测试的表级不变量，
 *     而不是散落在调用点里的魔法数字；
 *  2. FE 面板展示的预期概率（push success / possession share）直接来自
 *     这些参数，调参时只需要改这里。
 */
export const DUEL_PROFILES = {
  /**
   * 中场拼抢：控球权归属。使用 `CONTEST_DUEL_CURVE`（baseline=0.5,
   * sensitivity=1.48, convexity=2.0），P(2.0) ≈ 80%。
   * 消除 r=1 死区的同时保留大差距加速：
   *   r=1.15 → 55.2%, r=1.50 → 66.1%, r=2.00 → 80.0%
   */
  midfield: {
    ...CONTEST_DUEL_CURVE,
  },
  /**
   * 推进对决：把球从后场推到射门位置。真实足球约 50-60%。
   *
   * 与 `midfield` 共享同一套 `CONTEST_DUEL_CURVE`（baseline=0.5,
   * sensitivity=1.48, convexity=2.0）：均势按 42.9% 中路(r=1.070) /
   * 57.1% 边路(r=1.349) 加权推进率 ≈ 57.7%，落在真实足球 50-60% 区间内。
   */
  push: {
    ...CONTEST_DUEL_CURVE,
  },
  /**
   * 中场断球（拦截）：防守方在推进阶段直接断下球权并立刻反击。
   *
   * baseline=0.10，sensitivity=1.3, convexity=0.8（温和凸性 + 0.18 硬顶），
   * 防止极端堆 7 后卫大巴把断球刷成“全场最高产进攻手段”。
   */
  intercept: {
    baseline: 0.1,
    sensitivity: 1.3,
    convexity: 0.8,
  },
  /** 角球：baseline=0.18 + `SET_PIECE_DUEL_CURVE`。 */
  corner: {
    baseline: 0.18,
    ...SET_PIECE_DUEL_CURVE,
  },
  /** 间接任意球：baseline=0.21 + `SET_PIECE_DUEL_CURVE`。 */
  indirectFreeKick: {
    baseline: 0.21,
    ...SET_PIECE_DUEL_CURVE,
  },
  /** 直接任意球：baseline=0.24 + `SET_PIECE_DUEL_CURVE`。 */
  directFreeKick: {
    baseline: 0.24,
    ...SET_PIECE_DUEL_CURVE,
  },
  /**
   * 点球：convexity=0 退化为线性 log-ratio（点球是单挑对决，不需要凸性放大），
   * sensitivity=1.585 精确保持 P(1.0)=75%、P(2.0)=90%。
   */
  penalty: {
    baseline: 0.75,
    sensitivity: 1.585,
    convexity: 0,
  },
} as const;

/**
 * Map position keys to bench config keys
 * FB = Fullback (covers LB/RB/WBL/WBR/LWB/RWB)
 * W = Winger (covers LW/RW/LM/RM)
 * CM = Central Midfield (covers AM/CM/DM all left/center/right variants)
 */
const POSITION_TO_BENCH_KEY: Record<string, keyof BenchConfig> = {
  // Goalkeeper
  GK: 'goalkeeper',
  // Center Back (3-slot family)
  CBL: 'centerBack',
  CB: 'centerBack',
  CBR: 'centerBack',
  // Legacy CD/CDL/CDR aliases — kept for historical data;
  // `attribute-calculator`'s SLOT_KEY_NORMALIZER folds them to
  // `CB` upstream, so this row is defence-in-depth only.
  CDL: 'centerBack',
  CD: 'centerBack',
  CDR: 'centerBack',
  // Fullback family (LB/RB/WBL/WBR/LWB/RWB).
  // `LWB`/`RWB` are the modern 1-slot wing-back names; `WBL`/`WBR`
  // are the legacy 3-slot left/right variants — both fold to the
  // same fullback bucket.
  LB: 'fullback',
  RB: 'fullback',
  WBL: 'fullback',
  WBR: 'fullback',
  LWB: 'fullback',
  RWB: 'fullback',
  // Winger (4 positions: LW, RW, LM, RM)
  LW: 'winger',
  RW: 'winger',
  LM: 'winger',
  RM: 'winger',
  // Central Midfield — 3-slot AM/CM/DM families (9 keys).
  // The legacy 3-slot CAM/CAML/CAMR and DMF/DMFL/DMFR/CDM keys are
  // kept here for symmetry; the normalizer folds them upstream.
  AML: 'centralMidfield',
  AM: 'centralMidfield',
  AMR: 'centralMidfield',
  CML: 'centralMidfield',
  CM: 'centralMidfield',
  CMR: 'centralMidfield',
  DML: 'centralMidfield',
  DM: 'centralMidfield',
  DMR: 'centralMidfield',
  CAML: 'centralMidfield',
  CAM: 'centralMidfield',
  CAMR: 'centralMidfield',
  DMF: 'centralMidfield',
  DMFL: 'centralMidfield',
  DMFR: 'centralMidfield',
  CDM: 'centralMidfield',
  // Forward (3 positions)
  CFL: 'forward',
  CF: 'forward',
  CFR: 'forward',
};

// ==================== POWER RATING HELPERS ====================
// Thresholds for all players (0-100 contribution). Output values
// are 0-20 power ratings on a 0.5-step ladder (40 rungs:
// 0, 0.5, 1, ..., 19.5, 20) so the snapshot's  field carries a
// smooth, evenly-spaced 0-20 number end-to-end. The FE just reads
// and displays - no rescaling.
//
// The threshold ladder is a linear mapping: rung `i` has
// `threshold = i * 2.2` and `power = i * 0.5`. So
// `contributionToStars(c)` is just `floor(c / 2.2) * 0.5`, with
// the index clamped to [0, 40] so out-of-range inputs still
// produce a valid 0–20 power rating (matches the legacy
// `Math.min(20, stars)` cap). No table needed at runtime — the
// legacy `STAR_THRESHOLDS` array allocated 41 objects at module
// load just to feed a 41-iteration linear scan inside
// `generateSnapshotEvent`, which fired ~22 times per snapshot ×
// ~18 snapshots = ~400 times per match. The closed form runs
// the same math in O(1) with no allocation.
function contributionToStars(contribution: number): number {
  const i = Math.floor(contribution / 1.5);
  if (i <= 0) return 0;
  return i * 0.25;
}

export interface MatchEvent {
  minute: number;
  /**
   * In-game clock at the moment the event is emitted, expressed as
   * seconds from the 1H kickoff (0 = 0'0", 2700 = 45'0", 5400 = 90'0",
   * 6300 = 105'0", 7200 = 120'0").
   *
   * Distinct from `minute` because the engine's simulation tick is
   * **per-half** — 1H ticks 1..45 map to in-game 1..45, but 2H ticks
   * 46..90 map to in-game 45..89 (the 2H kickoff is at in-game 45'0",
   * not 46'0"). `clockSeconds` collapses that off-by-one so a 1H
   * whistle (engine `minute: 45+N1`) and a 2H kickoff (engine
   * `minute: 46`) can share the same in-game instant when N1=0
   * (both = 2700) and be told apart by `period` / `type`.
   *
   * The FE uses `(period, clockSeconds)` as the canonical sort key;
   * `minute` is kept on the wire for back-compat with the 5-min
   * snapshot cadence and the existing i18n `45'+1'""` formatter.
   */
  clockSeconds: number;
  type:
    | 'goal'
    | 'miss'
    | 'save'
    | 'turnover'
    | 'advance'
    | 'snapshot'
    | 'shot'
    | 'corner'
    | 'foul'
    | 'yellow_card'
    | 'red_card'
    | 'offside'
    | 'substitution'
    | 'injury'
    | 'penalty_start'
    | 'penalty_goal'
    | 'penalty_miss'
    | 'kickoff'
    | 'half_time'
    | 'second_half'
    | 'full_time'
    | 'tactical_change'
    | 'tactics_announcement'
    | 'attack_sequence'
    | 'free_kick';
  teamName?: string;
  teamId?: string;
  playerId?: number;
  relatedPlayerId?: number; // For assists, second yellow cards, etc.
  phase?: string;
  lane?: string;
  data?: Record<string, any>;
  specialtyContributions?: SpecialtyContribution[];
  eventScheduledTime?: Date; // Real-world time when this event should be revealed (calculated by processor)
}

// ============================================================================
// Push-phase player duel weights
// ============================================================================
//
// `simulateKeyMoment` picks one attacker (from the possession team) and one
// defender (from the defending team) for each push duel, using these
// integer weights per slot. Slots not in the table get weight 0, which
// makes the picker skip them — so a 3-5-2 formation with no RB naturally
// falls back to RWB / CBR / DMFR without any formation-specific branching.
//
// `attackingLane` is the lane the possession team is pushing down, in
// their own half: 'left' / 'center' / 'right'. The defending side picks
// from the **mirror** lane, so `attackingLane = 'left'` ⇒ defender comes
// from the right (RB region). This matches real football: a left-side
// winger's primary opponent is the right-back.
//
// GK is intentionally absent from all tables — goalkeepers don't take
// part in the open-field push duel. (Corner-kick / cross / set-piece
// saves happen in a separate code path; this picker only fires in
// `recordAttackSequence`'s push phase.)
//
// To re-tune, change weights here; the picker is unit-tested against
// these exact values. The defensive side's GK row is left as 0
// explicitly so future code that wants to add a "GK rushes out" branch
// can flip a single number without touching the picker.

const PUSH_ATTACKER_WEIGHT: Record<Lane, Record<string, number>> = {
  left: {
    // Winger-led run, supported by the fullback / wingback / left-side mids
    LW: 10,
    LM: 6,
    LB: 4,
    LWB: 4,
    CML: 4,
    CM: 2,
    AML: 3,
    CAML: 3,
    DML: 2,
    DMFL: 2,
    CFL: 2,
  },
  center: {
    // Striker drops short, central mids drive through the middle
    CF: 10,
    CFL: 8,
    CFR: 8,
    CM: 7,
    CML: 6,
    CMR: 6,
    AM: 5,
    AML: 4,
    AMR: 4,
    CAM: 5,
    CAML: 4,
    CAMR: 4,
    DM: 4,
    DML: 2,
    DMR: 2,
    DMF: 4,
    DMFL: 2,
    DMFR: 2,
    CB: 2,
    CBL: 1,
    CBR: 1,
  },
  right: {
    // Mirror of `left`
    RW: 10,
    RM: 6,
    RB: 4,
    RWB: 4,
    CMR: 4,
    CM: 2,
    AMR: 3,
    CAMR: 3,
    DMR: 2,
    DMFR: 2,
    CFR: 2,
  },
};

const PUSH_DEFENDER_WEIGHT: Record<Lane, Record<string, number>> = {
  left: {
    // Attacker coming from their left ⇒ defender on the right side
    RB: 10,
    RWB: 7,
    CBR: 6,
    CB: 3,
    DMR: 5,
    DMFR: 5,
    CMR: 3,
    CM: 2,
    AMR: 2,
    CAMR: 2,
    CFR: 1,
  },
  center: {
    // Central defender + defensive mid screen the middle
    CB: 10,
    CBL: 8,
    CBR: 8,
    DM: 8,
    DML: 6,
    DMR: 6,
    DMF: 8,
    DMFL: 6,
    DMFR: 6,
    CM: 4,
    CML: 3,
    CMR: 3,
    AM: 2,
    AML: 1,
    AMR: 1,
    CAM: 2,
    CAML: 1,
    CAMR: 1,
  },
  right: {
    // Mirror of `left` defender
    LB: 10,
    LWB: 7,
    CBL: 6,
    CB: 3,
    DML: 5,
    DMFL: 5,
    CML: 3,
    CM: 2,
    AML: 2,
    CAML: 2,
    CFL: 1,
  },
};

// Position-bucket predicates for shooter / long-shot / assist selection.
// Avoid bare `.includes('W')` (which misclassified LWB/RWB as wingers and
// excluded LM/RM wide midfielders).
function isForwardSlot(k: string): boolean {
  return k.startsWith('CF') || k === 'ST';
}

function isWideAttackerSlot(k: string): boolean {
  return (
    (k.startsWith('LW') && !k.startsWith('LWB')) ||
    (k.startsWith('RW') && !k.startsWith('RWB')) ||
    k.startsWith('LM') ||
    k.startsWith('RM') ||
    k === 'WML' ||
    k === 'WMR'
  );
}

function isWingBackSlot(k: string): boolean {
  return k === 'LWB' || k === 'RWB' || k === 'WBL' || k === 'WBR' || k === 'WB';
}

function isWideCrossAssisterSlot(k: string): boolean {
  return (
    k.startsWith('LB') ||
    k.startsWith('RB') ||
    isWingBackSlot(k) ||
    isWideAttackerSlot(k)
  );
}

function isAttackingMidSlot(k: string): boolean {
  return k.includes('AM');
}

function isCentralMidSlot(k: string): boolean {
  return k.includes('CM');
}

function isPreferredAssisterSlot(k: string): boolean {
  return (
    isAttackingMidSlot(k) ||
    isCentralMidSlot(k) ||
    isWideAttackerSlot(k) ||
    isWingBackSlot(k)
  );
}

/** How a set-piece delivery ended up in the net. */
type SetPieceFinish = 'header' | 'volley' | 'tap_in' | 'direct';

/**
 * The outcome of one set-piece delivery, as the payload and the stat sheet
 * both need it. `scorer` is the player credited with the goal; `targetId` is
 * the player who attacked the cross (`null` when the delivery went in
 * directly, i.e. `finish === 'direct'`).
 */
interface SetPieceAttack {
  scorer: Player;
  targetId: number | null;
  finish: SetPieceFinish;
  data: Record<string, unknown>;
}

export class MatchEngine {
  private time: number = 0;
  private events: MatchEvent[] = [];

  /**
   * Engine phase guard. Tracks which segment of the match has
   * been simulated. Each engine instance is single-use — the
   * engine worker creates a fresh MatchEngine per match run,
   * and the simulate* methods reject out-of-order calls.
   *
   * Why a state machine: the old code allowed
   *   engine.simulateMatch();
   *   engine.simulateExtraTime();
   *   engine.simulateExtraTime();   // <- silently appends AGAIN
   *
   * The third call would push another batch of ET events onto
   * `this.events`, which the persistence layer would then
   * double-insert into `match_event` if the worker retried.
   * A test in `match.engine.spec.ts` already acknowledged this
   * as footgun ("might define 'weird' behavior"). The guard
   * makes the failure mode loud.
   */
  private phase: 'idle' | 'match' | 'extra' | 'penalties' = 'idle';
  public homeScore: number = 0;
  public awayScore: number = 0;

  /**
   * Indices of tactical instructions that have already run, per side.
   *
   * A condition is no longer evaluated only at the instruction's own
   * minute — an instruction becomes *eligible* at its minute and then
   * stays pending until its trigger first holds (see
   * `applyInstructionsForTeam`). That turns "fires at minute N if
   * leading" into "fires at the first minute ≥ N in which we are
   * leading", which is how a manager reads 「领先时换人」 anyway. The
   * cost is that the engine must remember what already ran, and it
   * must NOT write that into the caller's `TacticalInstruction`
   * objects: those come from the processor and a retried or replayed
   * simulation would then inherit the previous run's flags.
   */
  private readonly homeInstructionFired = new Set<number>();
  private readonly awayInstructionFired = new Set<number>();

  /**
   * Per-half injury time actually simulated. Populated by
   * `simulateMatch()` and `simulateExtraTime()` after each
   * half's stoppage calculation. The processor reads these
   * instead of rolling its own 1-5 random — the engine is now
   * the single source of truth for "how much stoppage was
   * played in this match".
   *
   * Range: 0-5 inclusive (user-specified minimum is 0 — a
   * clean half can still end on the dot of 45/90/105/120).
   */
  public firstHalfInjuryTime: number = 0;
  public secondHalfInjuryTime: number = 0;
  public extraTimeFirstHalfInjury: number = 0;
  public extraTimeSecondHalfInjury: number = 0;

  /**
   * How many stoppage-time key moments were actually BAKED for each
   * regulation half (the draw from `INJURY_SHOT_DISTRIBUTION`).
   *
   * Exposed for instrumentation only: the event stream cannot be used to
   * count chances reliably, because a key moment that opens with a foul
   * (`simulateKeyMoment`'s Step 1) returns before any shot outcome and
   * emits only the set-piece event the foul produced. Reading these two
   * numbers is the only faithful way to verify the distribution.
   */
  public firstHalfStoppageMoments: number = 0;
  public secondHalfStoppageMoments: number = 0;

  /**
   * Per-half stoppage-causing event counters. Reset by
   * `resetHalfStats()` at the top of each half (regular
   * 1st/2nd, ET 1st/2nd) and read by `computeInjuryTime()`
   * to derive the stoppage minutes. Counters are bumped from
   * the actual event-emit paths (`resolveFoul`,
   * `checkAndGenerateInjury`) so the same value can be used
   * both for stats and for the calculation.
   */
  private halfStats: {
    fouls: number;
    yellowCards: number;
    redCards: number;
    injuries: number;
  } = { fouls: 0, yellowCards: 0, redCards: 0, injuries: 0 };

  /**
   * Which in-game period the current minute belongs to. Set
   * by `simulateMinute()` so the per-half wrap-up code can
   * emit the right `period` field on events pushed after
   * `simulateKeyMoment` / `resolveFoul` (e.g. the half-time
   * event itself carries `period: 'half_time'`).
   *
   * The `injury` variants are used for minutes 45+1..45+N
   * (first-half stoppage) and 90+1..90+M (second-half
   * stoppage) so the FE can render them as a distinct band
   * on the match timeline.
   */
  private currentPeriod:
    | 'first_half'
    | 'first_half_injury'
    | 'second_half'
    | 'second_half_injury'
    | 'extra_time_first_half'
    | 'extra_time_first_half_injury'
    | 'extra_time_second_half'
    | 'extra_time_second_half_injury' = 'first_half';

  /**
   * Pre-baked set of "key moment" minutes for the half being
   * simulated. `simulateMatch()` / `simulateExtraTime()` set
   * this before each half's minute loop, then clear it after
   * the half ends so the per-minute helper can look it up
   * without juggling local closures. `null` means "no key
   * moments this minute" — used during injury time, where
   * we suppress attacks entirely.
   */
  private currentMomentTimes: Set<number> | null = null;

  /**
   * In-game clock seconds for the current simulation tick. Cached
   * at the top of `simulateMinute` so every event the helper
   * pushes (snapshot, key moment, foul, injury, sub) can stamp
   * itself without re-deriving the mapping. Boundary events
   * (whistles, kickoffs pushed outside `simulateMinute`) compute
   * `clockSeconds` from their literal minute — see
   * `engineMinuteToClockSeconds` for the per-period mapping.
   */
  private currentClockSeconds: number = 0;

  /**
   * Compute stoppage minutes for the just-finished half.
   *
   * Per design (2026-08-18, simpler formula requested by
   * `Sw1Ng`): each significant stoppage-causing event adds a
   * fixed weight, then the total is capped at 5. There is no
   * floor — a half with zero injuries/cards/fouls ends on
   * the dot of 45/90/105/120. Weights are tuned to real
   * football practice:
   *
   *   - 1 injury   ≈ 1 min  (a serious injury needs treatment)
   *   - 1 red card ≈ 1 min  (dismissal + paperwork)
   *   - 2 yellows  ≈ 1 min  (a 2nd-yellow dismissal)
   *   - 6 fouls    ≈ 1 min  (the average foul "costs" ~10s)
   *
   * Why `Math.floor(fouls/6)` and not a linear weight: foul
   * volume is high (~15/half) and we don't want every
   * mediocre foul to bloat stoppage. The integer division
   * keeps the per-foul contribution to a sixth and rounds
   * down so 5 fouls still gives 0 — matching the "lots of
   * fouls but no real stoppages" feel of a typical half.
   */
  private static computeInjuryTime(s: {
    fouls: number;
    yellowCards: number;
    redCards: number;
    injuries: number;
  }): number {
    const total =
      s.injuries +
      s.redCards +
      Math.floor(s.yellowCards / 2) +
      Math.floor(s.fouls / 6);
    return Math.min(5, total);
  }

  private resetHalfStats(): void {
    this.halfStats = {
      fouls: 0,
      yellowCards: 0,
      redCards: 0,
      injuries: 0,
    };
  }

  /**
   * Map an engine simulation tick `t` to in-game clock seconds.
   *
   * The engine's tick counter is per-half:
   *   - 1H reg:  t=1..45             → in-game 1'..45'
   *   - 1H inj:  t=46..45+N1         → in-game 46'..(45+N1)'
   *   - 2H reg:  t=46..90            → in-game 45'..89'
   *   - 2H inj:  t=91..90+M          → in-game 90'..(89+M)'
   *   - ET1 reg: t=91..105           → in-game 90'..104'
   *   - ET1 inj: t=106..105+N2       → in-game 105'..(104+N2)'
   *   - ET2 reg: t=106..120          → in-game 105'..119'
   *   - ET2 inj: t=121..120+M2       → in-game 120'..(119+M2)'
   *
   * Why 2H / ET2H tick is `t-1`: each half starts at the *previous*
   * whistle's in-game minute. 2H reg tick 46 IS the 2H kickoff at
   * in-game 45'0" — without the `-1` we'd label a 2H kickoff as
   * "46'0"" which is wrong (and collides with 1H injury when N1>0).
   * ET2H reg tick 106 is the ET 2H kickoff at in-game 105'0".
   *
   * Boundary events (whistles, kickoffs pushed outside `simulateMinute`)
   * use literal values, NOT this helper — see the comment at each
   * push site.
   */
  private engineMinuteToClockSeconds(
    t: number,
    period:
      | 'first_half'
      | 'first_half_injury'
      | 'second_half'
      | 'second_half_injury'
      | 'extra_time_first_half'
      | 'extra_time_first_half_injury'
      | 'extra_time_second_half'
      | 'extra_time_second_half_injury',
  ): number {
    if (
      period === 'second_half' ||
      period === 'second_half_injury' ||
      period === 'extra_time_second_half' ||
      period === 'extra_time_second_half_injury'
    ) {
      return (t - 1) * 60;
    }
    return t * 60;
  }

  // ---------------------------------------------------------------------------
  // Per-minute simulation body. Pulled out of the previous inline loop so all
  // four halves (1H, 2H, ET1, ET2) and their four injury-time stretches can
  // share the same code path. `period` and `isInjuryTime` are plumbed into
  // every event the helpers (`simulateKeyMoment`, `resolveFoul`,
  // `checkAndGenerateInjury`) push so the wire format carries a meaningful
  // `period` for FE rendering, not just a "phase === 'match'" boolean.
  // ---------------------------------------------------------------------------
  private simulateMinute(
    t: number,
    period:
      | 'first_half'
      | 'first_half_injury'
      | 'second_half'
      | 'second_half_injury'
      | 'extra_time_first_half'
      | 'extra_time_first_half_injury'
      | 'extra_time_second_half'
      | 'extra_time_second_half_injury',
    isInjuryTime: boolean,
  ): void {
    this.time = t;
    this.currentPeriod = period;
    this.currentClockSeconds = this.engineMinuteToClockSeconds(t, period);

    // 1. Process tactical instructions (no-op for the wrapping half-end
    //    transition minutes, but harmless to call).
    this.processTacticalInstructions(t);

    // 2. Update condition (stamina decay & break recovery).
    //    - 46' (after 15-min half-time): full 1.0x recovery
    //    - 91' (after 5-min break before ET1): 0.4x recovery
    //    - 106' (after 1-min swap-ends before ET2): 0.15x recovery
    //    Previously 91' had zero recovery while 106' granted a full 15-min
    //    half-time recovery, which caused players to finish 120' fresher
    //    than they were at 105'.
    const recoveryFactor =
      period === 'second_half' && t === 46
        ? 1.0
        : period === 'extra_time_first_half' && t === 91
          ? 0.4
          : period === 'extra_time_second_half' && t === 106
            ? 0.15
            : 0;
    this.homeTeam.updateCondition(1, recoveryFactor, t);
    this.awayTeam.updateCondition(1, recoveryFactor, t);

    // 3. Generate snapshot on the legacy cadence. We keep the existing
    //    special-cased minutes (45/46/90 for regulation, 105/120 for ET)
    //    so downstream snapshot consumers don't see a new pattern.
    const isSnapshotMinute =
      t % 5 === 0 ||
      t === 45 ||
      t === 46 ||
      t === 90 ||
      t === 91 ||
      t === 105 ||
      t === 106 ||
      t === 120;
    if (isSnapshotMinute) {
      this.homeTeam.updateSnapshot(t, this.homeTactics.pitchWidth);
      this.awayTeam.updateSnapshot(t, this.awayTactics.pitchWidth);
      this.generateSnapshotEvent(t);
    }

    // 4. Key moments — only on the engine's pre-baked `momentTimes` set,
    //    and **never** during injury time. Real football's stoppage is
    //    a couple of minutes of set pieces + cards; burning a 5-minute
    //    attack sequence on `simulateKeyMoment` would flood the event
    //    log with fabricated drama.
    //
    // 5. Per-minute independent foul (step 5 below). Real football:
    //    ~10-15 fouls per team per 90. We retain 12% per minute for
    //    regulation halves, 4% in injury time.
    //
    // [Bug fix 2026-08-19] Both step 4 (open-play goals inside
    // `simulateKeyMoment`) and step 5 (set-piece goals from
    // `resolveFoul` → `resolveSetPieceFromFoul` → `resolvePenalty` /
    // `resolveIndirectFreeKick` / `resolveDirectFreeKick` / `resolveCorner`)
    // can push a goal event in the same minute. The score scan must
    // cover BOTH paths, not just step 4 — otherwise set-piece goals
    // land in `match_event` but never increment `homeScore` /
    // `awayScore`, so `half_time` / `full_time` data, the match row,
    // and `match_team_stats.currentScore` all diverge from the event
    // log. The first version of this fix lived in the previous
    // `simulateMatch` minute loop (commit 30099d5); it got accidentally
    // re-inlined inside the `if (momentTimes.has(t))` block when
    // `simulateMinute` was extracted in 603b5b2. Putting the scan
    // back at the minute level is the same idea, just adapted to
    // the helper-method shape.
    const momentTimes = this.currentMomentTimes;
    const startOfMinute = this.events.length;
    if (momentTimes && momentTimes.has(t)) {
      this.simulateKeyMoment();
    }

    // Per-minute independent foul. Damped in injury time (halved from 0.12/0.04 to ~8-9 fouls/match).
    const foulProb = isInjuryTime ? 0.02 : 0.06;
    if (t > 0 && Math.random() < foulProb) {
      this.resolveFoul();
    }

    // One canonical score scan per minute. Count every goal event
    // pushed during this minute — open-play from the key-moment path
    // AND set-piece from the foul path. Exactly once per goal,
    // regardless of which entry point emitted it.
    //
    // Index loop rather than `this.events.slice(startOfMinute)`: the slice
    // allocated a fresh array on every one of the ~100 simulated minutes,
    // almost always empty, purely to iterate it once.
    for (let i = startOfMinute; i < this.events.length; i++) {
      const event = this.events[i];
      if (event.type === 'goal') {
        if (event.teamName === this.homeTeam.name) this.homeScore++;
        else this.awayScore++;
      }
    }
  }

  private possessionTeam: Team;
  private defendingTeam: Team;
  private freshPossession: boolean = false; // 刚获得球权，第一次进攻享受反击加成
  private specialtyBudget = new SpecialtyV3Budget();

  private currentLane: Lane = 'center';
  private knownPlayerIds: Set<number> = new Set();
  private lastSnapshotPlayerState: Map<number, Record<string, unknown>> =
    new Map();

  // 位置契合度只取决于 (球员属性, 位置) —— 两者在一场比赛里都不变，
  // 但 `mapPlayerStates` 每 5 分钟给每个在场球员重算一遍（22 人 × 18 次
  // ≈ 400 次/场），而 `calculatePositionFit` 内部要做 9 次
  // `computeWeightedSum` + 9 次 `Object.keys`（每次都在分配数组）。
  // 纯记忆化，不改变任何数值。
  private positionFitCache = new Map<
    number,
    { key: string; value: number }
  >();

  private getPositionFit(player: Player, positionKey: string): number {
    const cached = this.positionFitCache.get(player.id);
    if (cached && cached.key === positionKey) return cached.value;

    const value = calculatePositionFit(player.attributes, positionKey);
    this.positionFitCache.set(player.id, { key: positionKey, value });
    return value;
  }

  // ------------------------------------------------------------------
  // Push-phase player duel state — populated by `simulateKeyMoment`'s
  // push block (or the LONG_SHOT branch), read by `recordAttackSequence`.
  // Reset at the top of each `simulateKeyMoment` call so a previous
  // sequence can't leak into the current one.
  // ------------------------------------------------------------------
  private pushDuelAttacker: TacticalPlayer | null = null;
  private pushDuelDefender: TacticalPlayer | null = null;
  private pushDuelMarginal: {
    attackerComposite: number | null;
    defenderComposite: number | null;
    marginal: number;
  } = { attackerComposite: null, defenderComposite: null, marginal: 0 };

  // 比赛统计
  private matchStats: {
    attackTypeStats: Record<
      string,
      { attempts: number; goals: number; shots: number }
    >;
    shotTypeStats: Record<
      string,
      {
        attempts: number;
        goals: number;
        saves: number;
        misses: number;
        blocks: number;
      }
    >;
    possessionStats: { home: number; away: number };
    /**
     * Total fouls committed per team, counted once per `resolveFoul`
     * call regardless of card outcome (yellow / red / plain). Plain
     * fouls no longer emit a `foul` event (see `resolveFoul`), so this
     * counter is the only way the team-level foul count survives into
     * the persisted `MatchTeamStatsEntity.fouls` column.
     */
    foulStats: { home: number; away: number };
  };

  // 球员比赛数据统计
  private playerMatchStats: Map<
    number,
    {
      goals: number;
      assists: number;
      tackles: number; // 抢断成功次数
      shots: number; // 射门尝试次数 (goal/miss/save/blocked)
      saves: number; // 门将扑救次数
      appearances: number; // 出场次数（用于判断是否上场）
      minutesPlayed: number;
      contributionSum: number; // 累计贡献值（用于计算平均值）
      contributionCount: number; // 贡献值记录次数
      starsSum: number; // 累计星级
    }
  > = new Map();

  // 球员贡献历史（用于计算平均值）
  private playerContributionHistory: Map<
    number,
    Array<{ minute: number; contribution: number; stars: number }>
  > = new Map();

  // 双方 lane strength 历史（用于计算平均值）
  private laneStrengthHistory: {
    home: Array<{
      minute: number;
      laneStrengths: TeamSnapshot['laneStrengths'];
    }>;
    away: Array<{
      minute: number;
      laneStrengths: TeamSnapshot['laneStrengths'];
    }>;
  } = { home: [], away: [] };

  /**
   * Running lane counters per team — used by the FE to render
   * per-snapshot panel rates that mirror the simulator exactly.
   *
   * - `attempts` / `pushSuccess`: empirical counts (kept for debugging and
   *   future use; not surfaced to the FE anymore).
   * - `pushProbabilitySum` / `midfieldProbabilitySum`: cumulative
   *   `duelProbability(...)` values from every push / midfield duel in
   *   this lane for this team. Snapshot emission divides by `attempts`
   *   to get the *expected* push success rate (probability) and by
   *   `attempts` (push) / `midfieldBattles` (midfield) to get the
   *   *expected* possession win rate. The FE reads these averages
   *   directly — no client-side division, no "1/1 = 100%" noise.
   *
   * Reset in the constructor so each engine instance starts fresh.
   */
  private laneCounters: {
    home: Record<
      Lane,
      {
        attempts: number;
        pushSuccess: number;
        pushProbabilitySum: number;
        midfieldProbabilitySum: number;
        midfieldBattles: number;
      }
    >;
    away: Record<
      Lane,
      {
        attempts: number;
        pushSuccess: number;
        pushProbabilitySum: number;
        midfieldProbabilitySum: number;
        midfieldBattles: number;
      }
    >;
  } = {
    home: {
      left: {
        attempts: 0,
        pushSuccess: 0,
        pushProbabilitySum: 0,
        midfieldProbabilitySum: 0,
        midfieldBattles: 0,
      },
      center: {
        attempts: 0,
        pushSuccess: 0,
        pushProbabilitySum: 0,
        midfieldProbabilitySum: 0,
        midfieldBattles: 0,
      },
      right: {
        attempts: 0,
        pushSuccess: 0,
        pushProbabilitySum: 0,
        midfieldProbabilitySum: 0,
        midfieldBattles: 0,
      },
    },
    away: {
      left: {
        attempts: 0,
        pushSuccess: 0,
        pushProbabilitySum: 0,
        midfieldProbabilitySum: 0,
        midfieldBattles: 0,
      },
      center: {
        attempts: 0,
        pushSuccess: 0,
        pushProbabilitySum: 0,
        midfieldProbabilitySum: 0,
        midfieldBattles: 0,
      },
      right: {
        attempts: 0,
        pushSuccess: 0,
        pushProbabilitySum: 0,
        midfieldProbabilitySum: 0,
        midfieldBattles: 0,
      },
    },
  };

  // 待记录的帽子戏法列表
  private pendingHatTricks: Array<{
    playerId: number;
    playerName: string;
    goals: number;
    minute: number;
  }> = [];

  constructor(
    public homeTeam: Team,
    public awayTeam: Team,
    private homeInstructions: TacticalInstruction[] = [],
    private awayInstructions: TacticalInstruction[] = [],
    private substitutePlayers: Map<number, TacticalPlayer> = new Map(), // All potential subs mapped by ID
    private homeBenchConfig: BenchConfig | null = null,
    private awayBenchConfig: BenchConfig | null = null,
    private weather: string = 'cloudy', // Default weather
    private homeTactics: TacticsConfig = DEFAULT_TACTICS,
    private awayTactics: TacticsConfig = DEFAULT_TACTICS,
    private logger?: LoggerService, // Optional Nest logger — passed from SimulationProcessor
    // Pre-computed crowd size from `match.attendance`. Sourced from the
    // pre-sim scheduler and emitted as an `attendance_announcement`
    // event at minute 0. Kept at the tail of the parameter list so the
    // legacy positional call sites in the spec (which never set
    // `attendance`) continue to compile — the field defaults to 0 and
    // the FE treats 0 as "no crowd context".
    private attendance: number = 0,
  ) {
    this.possessionTeam = homeTeam;
    this.defendingTeam = awayTeam;

    // Clone tactical configs so in-match `tactic_change` instructions mutate
    // only this match instance and never pollute `DEFAULT_TACTICS` or
    // caller-owned objects.
    this.homeTactics = { ...homeTactics };
    this.awayTactics = { ...awayTactics };

    // 球队战术 → 全局风格修正。放在构造器里一次性写入，之后所有读取点
    // （推进力、控球、拦截、犯规、体能、进攻方式组合）都走 Team.style，
    // 不散落在各阶段。不选战术时解析出来是全中性，行为与引入前逐位一致。
    homeTeam.style = resolveTeamTacticStyle(homeTactics.teamTactic);
    awayTeam.style = resolveTeamTacticStyle(awayTactics.teamTactic);

    // Register starting lineups and initialize player stats
    [...homeTeam.players, ...awayTeam.players].forEach((p) => {
      const player = p.player as Player;
      this.knownPlayerIds.add(player.id);
      this.playerMatchStats.set(player.id, {
        goals: 0,
        assists: 0,
        tackles: 0,
        shots: 0,
        saves: 0,
        appearances: 1, // Starting players have 1 appearance
        minutesPlayed: 0,
        contributionSum: 0,
        contributionCount: 0,
        starsSum: 0,
      });
      this.playerContributionHistory.set(player.id, []);
    });

    // 初始化比赛统计
    this.matchStats = {
      attackTypeStats: {},
      shotTypeStats: {},
      possessionStats: { home: 0, away: 0 },
      foulStats: { home: 0, away: 0 },
    };

    // 初始化攻击类型统计（只使用字符串键）
    Object.keys(AttackType).forEach((key) => {
      if (isNaN(Number(key))) {
        this.matchStats.attackTypeStats[key] = {
          attempts: 0,
          goals: 0,
          shots: 0,
        };
      }
    });

    // 初始化射门类型统计（只使用字符串键）
    Object.keys(ShotType).forEach((key) => {
      if (isNaN(Number(key))) {
        this.matchStats.shotTypeStats[key] = {
          attempts: 0,
          goals: 0,
          saves: 0,
          misses: 0,
          blocks: 0,
        };
      }
    });
  }

  // ==========================================================================
  // Push-phase player duel helpers
  // ==========================================================================

  /**
   * Pick a non-sent-off player from `team` whose `positionKey` has a
   * positive weight in `weightTable`, weighted-random. Returns `null`
   * only if every candidate maps to weight 0 (a fully filtered pool
   * — the caller falls back to the existing pre-push attacker in that
   * case rather than aborting the simulation).
   *
   * Filters out:
   *   - Sent-off players (already on the sideline)
   *   - Substitutes whose `entryMinute` is in the future relative to
   *     `this.time` (a player can't push the ball if they haven't
   *     come on yet)
   *
   * The candidate pool is built first, then a single `Math.random()`
   * draw walks the cumulative-weight array. The `pool.length - 1`
   * fallback at the end is defensive against floating-point drift on
   * the final subtraction — without it an extreme `r` value
   * (Math.random() * totalWeight returning exactly totalWeight due
   * to rounding) would leave the function returning undefined.
   */
  private pickPlayerBySlotWeight(
    team: Team,
    weightTable: Record<string, number>,
  ): TacticalPlayer | null {
    // Single-pass weighted pick. The legacy code did three
    // separate walks of the team:
    //   1. `filter` (eligibility + lookup #1 of weightTable[pos])
    //   2. `reduce` (lookup #2 of weightTable[pos])
    //   3. `for` loop (lookup #3 of weightTable[pos])
    // Each call cost 3N lookups + 2 array allocations. Here we do
    // it in one pass: filter into `candidates`, then walk
    // `candidates` once to compute totalWeight and once more to
    // pick. The weight is cached on a parallel array so the
    // `weightTable` lookup fires exactly once per player.
    const candidates: TacticalPlayer[] = [];
    const weights: number[] = [];
    for (const p of team.players) {
      if (p.isSentOff) continue;
      if (p.entryMinute !== undefined && p.entryMinute > this.time) continue;
      const w = weightTable[p.positionKey] ?? 0;
      if (w <= 0) continue;
      candidates.push(p);
      weights.push(w);
    }
    if (candidates.length === 0) return null;

    let totalWeight = 0;
    for (let i = 0; i < weights.length; i++) totalWeight += weights[i];
    if (totalWeight <= 0) return null;

    let r = Math.random() * totalWeight;
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r <= 0) return candidates[i];
    }
    return candidates[candidates.length - 1];
  }

  /**
   * Composite score for a player on the **attacking** side of a push
   * duel. `dribbling` is the primary attribute (carry / beat-the-man);
   * `passing` and `pace` are secondary. Primary gets weight 2 so it
   * dominates 50% of the composite — the rest of the offensive skill
   * profile still matters, but the 1-v-1 is fundamentally about
   * whether the attacker can wriggle past his marker.
   *
   * Each attribute falls back to 50 when missing, so legacy test
   * fixtures (which only set a subset of attributes) and the
   * `coreSpecialty`-less synthetic players in the spec don't crash
   * the engine with NaN.
   */
  private getOffensiveComposite(p: Player): number {
    const a = p.attributes as unknown as Record<string, number | undefined>;
    const dribbling = a.dribbling ?? 10;
    const passing = a.passing ?? 10;
    const pace = a.pace ?? 10;
    return (dribbling * 2 + passing + pace) / 4;
  }

  /**
   * Composite score for a player on the **defending** side of a push
   * duel. `defending` is the primary attribute (tackle / intercept);
   * `positioning` and `composure` are secondary. Mirrors the
   * offensive formula so the two scores are on the same 0-20 scale
   * and the marginal comparison (see `computePlayerMarginal`) is
   * symmetric.
   */
  private getDefensiveComposite(p: Player): number {
    const a = p.attributes as unknown as Record<string, number | undefined>;
    const defending = a.defending ?? 10;
    const positioning = a.positioning ?? 10;
    const composure = a.composure ?? 10;
    return (defending * 2 + positioning + composure) / 4;
  }

  /**
   * Per-side `[-0.1, 0.1]` marginal: how much better (or worse) this
   * player is than the average of active outfield teammates on the same team.
   *
   * The 20-point divisor maps a 2-point gap on the 0-20 attribute scale
   * to the `±0.1` cap. Clamped to `[-0.1, 0.1]`.
   */
  private computePlayerMarginal(
    player: TacticalPlayer,
    team: Team,
    scoreOf: (p: Player) => number,
  ): { marginal: number; playerComposite: number } {
    let baselineSum = 0;
    let baselineCount = 0;
    for (const p of team.players) {
      if (p === player || p.isSentOff || p.positionKey.includes('GK')) continue;
      baselineSum += scoreOf(p.player as Player);
      baselineCount++;
    }
    const playerScore = scoreOf(player.player as Player);
    const baseline =
      baselineCount > 0 ? baselineSum / baselineCount : playerScore;
    const raw = (playerScore - baseline) / 20;
    return {
      marginal: Math.max(-0.1, Math.min(0.1, raw)),
      playerComposite: playerScore,
    };
  }

  /**
   * Final push-phase marginal. The attacker being above his slot
   * average pushes the marginal **up** (he wins more); the defender
   * being above his slot average pushes the marginal **down** (he
   * shuts down more attacks). Dividing by 2 keeps the combined
   * marginal inside `[-0.1, 0.1]` — the worst case is
   * "+0.1 - (-0.1) = 0.2" before the divide, "0.1" after.
   *
   * Either side being `null` (picker returned no candidate, e.g. an
   * exotic formation) yields a 0 marginal from that side, so the
   * remaining side's signal still flows through.
   */
  private computePushMarginal(
    attacker: TacticalPlayer | null,
    defender: TacticalPlayer | null,
  ): { attackerComposite: number | null; defenderComposite: number | null; marginal: number } {
    if (!attacker || !defender) {
      return { attackerComposite: null, defenderComposite: null, marginal: 0 };
    }
    const att = this.computePlayerMarginal(
      attacker,
      this.possessionTeam,
      this.getOffensiveComposite,
    );
    const def = this.computePlayerMarginal(
      defender,
      this.defendingTeam,
      this.getDefensiveComposite,
    );
    return {
      // Reuse the composites computed inside `computePlayerMarginal`
      // — saves one `getOffensiveComposite` + one
      // `getDefensiveComposite` call per push (each composes
      // 3 attribute lookups + 4 arithmetic ops).
      attackerComposite: att.playerComposite,
      defenderComposite: def.playerComposite,
      // att better ⇒ + ; def better ⇒ −
      marginal: (att.marginal - def.marginal) / 2,
    };
  }

  /**
   * Get tactics config for a team
   */
  private getTacticsForTeam(team: Team): TacticsConfig {
    return team === this.homeTeam ? this.homeTactics : this.awayTactics;
  }

  /**
   * Pick the player who replaces an injured starter.
   *
   * Order of preference:
   *   1. the manager's bench slot for that position (`bench_config`),
   *   2. any still-spare bench player of the same family
   *      (a CB for a CB),
   *   3. any still-spare bench player — a real dugout sends on whoever
   *      is left rather than playing the rest a man down.
   *
   * Step 2/3 exist because `bench_config` is opt-in: a manager who never
   * opened the bench editor (and every BOT side) stores `null`, and the
   * old early `if (!benchConfig) return null` turned *every* injury into
   * a send-off. The bench itself always exists — the substitution plan
   * (`substitutionsV2`) populates `substitutePlayers` — so falling back
   * to it is what the player expects to see.
   *
   * A returned player is removed from `substitutePlayers`, so the same
   * body cannot be introduced twice.
   */
  private getSubstituteForPosition(
    benchConfig: BenchConfig | null,
    positionKey: string,
  ): TacticalPlayer | null {
    const benchKey = POSITION_TO_BENCH_KEY[positionKey];

    // 1. The manager's explicit plan for this slot.
    const configuredId = benchConfig && benchKey ? benchConfig[benchKey] : null;
    if (configuredId) {
      const configured = this.takeBenchPlayer(configuredId);
      if (configured) return configured;
    }

    // 2./3. Same family first, then anyone still sitting down.
    return this.takeSpareBenchPlayer(benchKey);
  }

  /** Remove and return a bench player by id (null if already used). */
  private takeBenchPlayer(playerId: number): TacticalPlayer | null {
    const sub = this.substitutePlayers.get(playerId);
    if (!sub) return null;
    this.substitutePlayers.delete(playerId);
    return sub;
  }

  /**
   * Remove and return any unused bench player, preferring the family the
   * injured starter played in.
   */
  private takeSpareBenchPlayer(
    preferredBenchKey: keyof BenchConfig | undefined,
  ): TacticalPlayer | null {
    const spare = [...this.substitutePlayers.values()];
    if (spare.length === 0) return null;

    const familyOf = (position: string | null | undefined) =>
      POSITION_TO_BENCH_KEY[(position ?? '').toUpperCase()];

    const preferred = preferredBenchKey
      ? spare.find(
          (tp) =>
            familyOf((tp.player as Player).position) === preferredBenchKey,
        )
      : undefined;

    const pick = preferred ?? spare[0];
    return this.takeBenchPlayer((pick.player as Player).id);
  }

  public simulateMatch(): MatchEvent[] {
    if (this.phase !== 'idle') {
      throw new Error(
        `MatchEngine.simulateMatch() called in phase '${this.phase}' — ` +
          `each engine instance is single-use; create a new MatchEngine to re-simulate`,
      );
    }
    this.phase = 'match';

    // 清除属性计算缓存，确保每次模拟从零开始
    AttributeCalculator.clearCache();

    // Pre-cache per-player contributions for both lineups so the
    // first `updateSnapshot` (minute 0) and every later one hit the
    // `contributionCache` instead of triggering a `calculateContributionRaw`
    // per dimension on each read. Without this, the first snapshot
    // does 22 players × 9 (lane, phase) combinations = 198 cache-miss
    // computations; with it, the loop body is pure Map lookups. Late
    // substitutions / position swaps also call
    // `preCachePlayerContributions` on their own, so this only
    // needs to cover the starting XI + bench.
    for (const tp of this.homeTeam.players) {
      AttributeCalculator.preCachePlayerContributions(
        tp.player as Player,
        tp.positionKey,
      );
    }
    for (const tp of this.awayTeam.players) {
      AttributeCalculator.preCachePlayerContributions(
        tp.player as Player,
        tp.positionKey,
      );
    }
    // Bench substitutes (positionKey = 'SUB' on entry — `preCache`
    // gracefully no-ops for unknown keys since
    // `normalizePositionKey('SUB')` returns 'SUB' which isn't in
    // POSITION_WEIGHTS, but we still want them cached at their
    // eventual position). Defer to `substitutePlayer` (which
    // pre-caches under the new position when a sub actually comes
    // on) — bench players on entry have no contribution to compute
    // yet.

    this.events = [];
    this.time = 0;
    this.freshPossession = false;

    // Pre-match build-up. Order matters: the feed renders these in
    // emission order, and a broadcast opens with the line-ups, then the
    // conditions, then the crowd, and only then kicks off. The whistle
    // used to be pushed first, so the feed read "and we're off!" above
    // the team sheets — the announcer spoiled the match before naming a
    // single player.
    //
    // `clockSeconds: 0` is the in-game kickoff time. Every minute-0
    // neutral event (intro / weather / attendance / kickoff) shares the
    // same value; the FE differentiates by `type`.

    // Player Introduction Event — the two starting elevens. Carries the
    // names and slots so the FE can print the team sheets instead of a
    // bare "11 vs 11".
    const getPlayerInfo = (p: TacticalPlayer) => ({
      id: (p.player as Player).id,
      name: (p.player as Player).name,
      // Canonical slot the editor stored (e.g. `CBL` not `CB`) so a
      // future FE blurb that renders "GK / CM" sees the same shape
      // the snapshot's `p` field emits. Falls back to the family
      // key for sub entrants who just swapped on.
      position: p.lineupSlotKey ?? p.positionKey,
    });

    // Get starting 11 (players with entryMinute === 0 or undefined)
    const homeStartingPlayers = this.homeTeam.players
      .filter((p) => !p.entryMinute || p.entryMinute === 0)
      .map(getPlayerInfo);
    const awayStartingPlayers = this.awayTeam.players
      .filter((p) => !p.entryMinute || p.entryMinute === 0)
      .map(getPlayerInfo);

    this.events.push(
      generatePlayerIntroductionEvent(
        0,
        this.homeTeam.name,
        this.awayTeam.name,
        homeStartingPlayers,
        awayStartingPlayers,
      ),
    );

    const computeFormation = (
      starters: Array<{ position: string }>,
    ): string => {
      const DEF = new Set([
        'LB',
        'RB',
        'LWB',
        'RWB',
        'WBL',
        'WBR',
        'CB',
        'CBL',
        'CBR',
        'CD',
        'CDL',
        'CDR',
      ]);
      const DM = new Set(['DM', 'DML', 'DMR', 'DMF', 'DMFL', 'DMFR', 'CDM']);
      const CM = new Set(['CM', 'CML', 'CMR', 'CMC', 'LM', 'RM', 'WML', 'WMR']);
      const AM = new Set(['AM', 'AML', 'AMR', 'CAM', 'CAML', 'CAMR']);
      const WINGERS = new Set(['LW', 'RW']);
      const CF = new Set(['CF', 'CFL', 'CFR', 'ST']);
      let def = 0;
      let dm = 0;
      let cm = 0;
      let am = 0;
      let wingers = 0;
      let cf = 0;
      for (const p of starters) {
        const key = (p.position || '').toUpperCase();
        if (DEF.has(key)) def++;
        else if (DM.has(key)) dm++;
        else if (CM.has(key)) cm++;
        else if (AM.has(key)) am++;
        else if (WINGERS.has(key)) wingers++;
        else if (CF.has(key)) cf++;
      }
      if (def + dm + cm + am + wingers + cf === 0) return '0-0-0';
      let fwd: number;
      if (am >= 1 && wingers >= 1 && cf === 1) {
        am += wingers;
        fwd = cf;
      } else {
        fwd = wingers + cf;
      }
      const midBands = [dm, cm, am].filter((n) => n > 0);
      if (midBands.length === 0) return `${def}-0-${fwd}`;
      return `${def}-${midBands.join('-')}-${fwd}`;
    };

    // Tactics Announcement Event — introduces both sides' starting shape and
    // game plan right after line-ups are read out.
    this.events.push(
      generateTacticsAnnouncementEvent(
        0,
        this.homeTeam.name,
        this.awayTeam.name,
        {
          formation: computeFormation(homeStartingPlayers),
          teamTactic: this.homeTactics.teamTactic ?? null,
          defensiveLine: this.homeTactics.defensiveLine,
          pitchWidth: this.homeTactics.pitchWidth,
        },
        {
          formation: computeFormation(awayStartingPlayers),
          teamTactic: this.awayTactics.teamTactic ?? null,
          defensiveLine: this.awayTactics.defensiveLine,
          pitchWidth: this.awayTactics.pitchWidth,
        },
      ),
    );

    // Weather Announcement Event
    this.events.push(
      generateWeatherAnnouncementEvent(
        0,
        this.weather,
        this.homeTeam.name,
        this.awayTeam.name,
      ),
    );

    // Attendance Announcement Event — separate neutral event so the FE
    // can render the crowd line independently of the weather one. The
    // value is read-only here; the upstream scheduler is responsible
    // for writing `match.attendance` before kicking off the engine,
    // and the API's completion step reuses that same figure instead of
    // drawing a second crowd, so the number announced here is the
    // number the match card shows afterwards.
    // A value of 0 (no upstream data) is preserved as-is so legacy
    // matches and tests still produce a syntactically valid event.
    this.events.push(
      generateAttendanceAnnouncementEvent(
        0,
        this.attendance,
        this.homeTeam.name,
        this.awayTeam.name,
      ),
    );

    // KICKOFF Event — single emission. Previously three `kickoff` events were
    // pushed (data-only, home, away); the FE had no way to dedupe them and
    // "And we're off!" rendered three times at minute 0.
    this.events.push({
      minute: 0,
      clockSeconds: 0,
      type: 'kickoff',
      data: {
        homeTeam: this.homeTeam.name,
        awayTeam: this.awayTeam.name,
        period: 'first_half',
      },
    });

    // Key moments for the WHOLE match, baked once across 1-90 and shared
    // by both halves. Each half's loop only consumes the minutes inside
    // its own span (1-45 / 46-90).
    //
    // 2026-10-16: settled at 20 after a sweep over 15 / 20 / 30 / 40.
    // The old `20` was ambiguous — both halves baked their own 1-90 set,
    // so only half of each bake ever fired and a match ran ~20 moments.
    // Once the bake was made honest that silently became 40 (≈18.7
    // shots/match). 20 shared keeps the reading honest and the volume
    // near the pre-fix level without touching any duel parameter.
    const MOMENTS_COUNT = 20;

    // Initial Snapshot
    this.homeTeam.updateSnapshot(0, this.homeTactics.pitchWidth);
    this.awayTeam.updateSnapshot(0, this.awayTactics.pitchWidth);
    // 1H kickoff is at in-game 0'0"; pass the override since
    // `simulateMinute` hasn't run yet and `this.currentClockSeconds`
    // is still at the constructor default (0 here, but be explicit).
    this.generateSnapshotEvent(0, 0);

    this.homeScore = 0;
    this.awayScore = 0;

    // [RFC injury-time-2026] Per-half phased loop. Replaces the
    // legacy single `for (let t = 1; t <= 90; t++)` that emitted
    // `half_time` retroactively at t=46 and never simulated any
    // stoppage. The new structure is:
    //
    //   1. First half           1..45
    //   2. First-half injury    46..45+N
    //   3. <half_time whistle>
    //   4. Second half          46..90
    //   5. Second-half injury   91..90+M
    //   6. <full_time whistle>
    //
    // Each phase runs the same `simulateMinute` body — only the
    // `period` label, the moment-time set, and the per-minute
    // foul probability change. `currentMomentTimes` is set on
    // each regulation half and cleared during injury time so
    // no fabricated key-moment attacks land in stoppage.
    // ---------------------------------------------------------------------

    // Regulation time — bake ONE set of `MOMENTS_COUNT` key moments across
    // the whole 1-90 window and share it between the halves. Each half's
    // loop only looks at the minutes inside its own span, so a 1-90 bake
    // gives roughly half the moments to each half (the count lands in the
    // 30-60 split at ±3, which is fine: `bakeMomentTimes` jitters inside
    // each bucket, it does not guarantee an even split).
    //
    // History: both halves used to bake their own 1-90 set and clear it in
    // between; then (earlier the same day) each half was given its own
    // half-range bake so that 20-per-half meant 40 a match. That doubled
    // the event count and, with it, shot volume. The maintainer asked for
    // a leaner match — 15 total — so the shared 1-90 bake is back, now
    // with the count it was always supposed to mean.
    //
    // Injury time never sees key moments: `currentMomentTimes` is cleared
    // before each stoppage loop.
    const momentTimes = this.bakeMomentTimes(MOMENTS_COUNT, 1, 90);

    // First half
    this.resetHalfStats();
    this.currentMomentTimes = momentTimes;
    for (let t = 1; t <= 45; t++) {
      this.simulateMinute(t, 'first_half', false);
    }

    // First-half injury time. Compute the stoppage from the half's
    // accumulated foul/card/injury counts, then bake a separate small
    // moment set for the stoppage window itself (usually empty — see
    // `INJURY_SHOT_DISTRIBUTION`) and loop 45+1..45+N with a dampened
    // foul probability. Anything scored here is counted by the normal
    // statistics, exactly like regulation: `simulateMinute` has no
    // period-specific branch for shots or goals.
    this.firstHalfInjuryTime = MatchEngine.computeInjuryTime(this.halfStats);
    this.currentMomentTimes = this.bakeStoppageMoments(
      this.firstHalfInjuryTime,
      45 + 1,
      45 + this.firstHalfInjuryTime,
    );
    this.firstHalfStoppageMoments = this.currentMomentTimes.size;
    for (let i = 1; i <= this.firstHalfInjuryTime; i++) {
      this.simulateMinute(45 + i, 'first_half_injury', true);
    }

    // Half-time whistle. The `minute` field reflects the
    // actual in-game clock at the moment the ref blows
    // (i.e. 45 + N, not always 45), and `injuryTime` is
    // surfaced in the data so the FE / processor can read
    // the stoppage without re-running `computeInjuryTime`.
    //
    // `clockSeconds` is the in-game minute * 60 — for the
    // no-stoppage case (N1=0) this is 2700, the SAME
    // value the 2H kickoff below will carry, so the two
    // events share the in-game instant and the FE can
    // disambiguate by `period` (1H end vs 2H start).
    this.events.push({
      minute: 45 + this.firstHalfInjuryTime,
      clockSeconds: (45 + this.firstHalfInjuryTime) * 60,
      type: 'half_time',
      data: {
        period: 'half_time',
        homeScore: this.homeScore,
        awayScore: this.awayScore,
        injuryTime: this.firstHalfInjuryTime,
      },
    });

    // Second-half kickoff. We preserve the legacy wire shape
    // (`type: 'second_half'`, `minute: 46`, `data.period:
    // 'second_half'`) so downstream consumers keyed on
    // `type === 'second_half'` keep working. `clockSeconds:
    // 2700` is the in-game 45'0" — always, regardless of N1
    // — so the 1H whistle above (N1=0 → clockSeconds 2700) and
    // this event land on the same in-game instant and the FE
    // tells them apart by `period` / `type`. With N1>0 the
    // whistle is at clockSeconds 2700+N1*60 and the kickoff
    // stays at 2700, mirroring how a real match ball is
    // kicked off at the 45'0" mark even after a multi-minute
    // stoppage in 1H.
    this.events.push({
      minute: 46,
      clockSeconds: 2700,
      type: 'second_half',
      data: {
        period: 'second_half',
        homeScore: this.homeScore,
        awayScore: this.awayScore,
      },
    });

    // Second half — same shared 1-90 set as the first half. Re-installing
    // it is required because the first-half stoppage loop above cleared
    // `currentMomentTimes`; the minutes below 46 in this set are already
    // consumed and simply never match, so the half only sees its own tail.
    this.resetHalfStats();
    this.currentMomentTimes = momentTimes;
    for (let t = 46; t <= 90; t++) {
      this.simulateMinute(t, 'second_half', false);
    }

    // Second-half injury time — same treatment as the first (see above):
    // its own small moment set over 91..90+M, on top of the 20 regulation
    // moments, so a long stoppage at the death can still turn the game.
    this.secondHalfInjuryTime = MatchEngine.computeInjuryTime(this.halfStats);
    this.currentMomentTimes = this.bakeStoppageMoments(
      this.secondHalfInjuryTime,
      90 + 1,
      90 + this.secondHalfInjuryTime,
    );
    this.secondHalfStoppageMoments = this.currentMomentTimes.size;
    for (let i = 1; i <= this.secondHalfInjuryTime; i++) {
      this.simulateMinute(90 + i, 'second_half_injury', true);
    }

    // FULL_TIME Event — the `minute` field follows the same
    // convention as `half_time` (actual stoppage-inclusive
    // clock), and `injuryTime` is included for symmetry so a
    // future FE can render "FT, +M stoppage" without reaching
    // back into `MatchEntity.firstHalfInjuryTime`. `clockSeconds`
    // is the in-game whistle time (90 + M minutes, expressed
    // in seconds).
    this.events.push({
      minute: 90 + this.secondHalfInjuryTime,
      clockSeconds: (90 + this.secondHalfInjuryTime) * 60,
      type: 'full_time',
      data: {
        homeScore: this.homeScore,
        awayScore: this.awayScore,
        injuryTime: this.secondHalfInjuryTime,
      },
    });

    // Finalize player minutes played — accounts for the stoppage
    // stretches so a player who came on at minute 60 gets 30+N
    // minutes played when N=secondHalfInjuryTime.
    this.finalizePlayerMinutes(90 + this.secondHalfInjuryTime);

    // Clear the per-half moment set so a subsequent call to
    // `simulateExtraTime()` (which sets its own) doesn't see
    // stale minutes.
    this.currentMomentTimes = null;

    return this.events;
  }

  /**
   * Pre-bake a "key moment" minute set: `count` evenly-spaced
   * buckets with a jitter inside each bucket, so per-minute
   * attack density stays roughly constant across the range.
   * Pulled out of `simulateMatch` / `simulateExtraTime` so
   * every phase can call it without duplicating the loop.
   *
   * Output is clamped to `[minMinute, maxMinute]`. The caller
   * must pass a range it is actually going to walk, otherwise
   * the moments outside it are baked and then never matched:
   *   regulation -> (MOMENTS_COUNT, 1, 90)   ← shared by both halves
   *   ET         -> (7, 91, 120)             ← shared by both ET halves
   */
  /**
   * Chance-count distribution for ONE half's stoppage time, indexed by
   * the stoppage length in minutes (1-5). Each row is
   * `[P(0 moments), P(1 moment), P(2 moments)]` and must sum to 1.
   *
   * Rationale (2026-10-16): stoppage used to be pure clock — no attack
   * could happen in it, so a "+4" board was just four dead minutes and a
   * last-gasp goal was impossible by construction. It should be able to
   * happen, but only rarely; and the longer the board, the likelier it
   * gets, so a long stop reads as late drama rather than filler.
   *
   * Expected moments per half: 1'→0.075, 2'→0.14, 3'→0.22, 4'→0.33,
   * 5'→0.45 — a 6x ramp from the shortest to the longest stoppage.
   * Typical halves stop 1-2 minutes, so across both halves the expected
   * count is ~0.15-0.25, i.e. roughly one match in four or five has a
   * single stoppage-time moment and 2 is a genuine rarity.
   *
   * These are tunables, not physics: adjust the ramp by editing the rows.
   */
  private static readonly INJURY_SHOT_DISTRIBUTION: Readonly<
    Record<number, readonly number[]>
  > = {
    1: [0.93, 0.065, 0.005],
    2: [0.88, 0.1, 0.02],
    3: [0.82, 0.14, 0.04],
    4: [0.74, 0.19, 0.07],
    5: [0.65, 0.25, 0.1],
  };

  /**
   * Pre-bake the key-moment minute set for one half's stoppage time.
   *
   * Draws a chance count `k` from `INJURY_SHOT_DISTRIBUTION[minutes]`
   * and then picks `k` distinct minutes at random inside
   * `[minMinute, maxMinute]`. The stoppage window is at most 5 minutes,
   * so reservoir-free repeated sampling is cheap and cannot loop forever:
   * we simply retry until `k` distinct minutes are collected, and
   * `k <= min(2, window)` by construction.
   *
   * Zero minutes means zero chances — a half that had no stoppage cannot
   * contain a stoppage-time attack. (This used to fall through the `??`
   * to the 5-minute row, which made plenty of no-stoppage halves draw a
   * chance that had nowhere to be placed.)
   *
   * Returns an empty set when the draw is 0 as well, which makes the
   * stoppage behave exactly as before for the (common) quiet case — no
   * extra branching needed in the minute loop.
   */
  private bakeStoppageMoments(minutes: number, minMinute: number, maxMinute: number): Set<number> {
    const result = new Set<number>();
    if (minutes <= 0) return result;

    const row = MatchEngine.INJURY_SHOT_DISTRIBUTION[minutes];
    if (!row) return result;

    // Inverse-CDF draw over [P(0), P(1), P(2)].
    let roll = Math.random();
    let count = 0;
    for (let i = 0; i < row.length; i++) {
      if (roll < row[i]) {
        count = i;
        break;
      }
      roll -= row[i];
      count = i + 1;
    }

    // `maxMinute - minMinute + 1` is the window size; never draw more
    // moments than there are minutes to place them in.
    const window = Math.max(1, maxMinute - minMinute + 1);
    const target = Math.min(count, window);
    while (result.size < target) {
      const picked = minMinute + Math.floor(Math.random() * window);
      result.add(Math.min(maxMinute, picked));
    }
    return result;
  }

  private bakeMomentTimes(count: number, minMinute: number, maxMinute: number): Set<number> {
    const span = maxMinute - minMinute + 1;
    const result = new Set<number>();
    for (let i = 0; i < count; i++) {
      let nextTime =
        (minMinute - 1 + ((i * span) / count + (Math.random() * span) / count)) | 0;
      if (nextTime < minMinute) nextTime = minMinute;
      if (nextTime > maxMinute) nextTime = maxMinute;
      result.add(nextTime);
    }
    return result;
  }

  public simulateExtraTime(): MatchEvent[] {
    if (this.phase !== 'match') {
      throw new Error(
        `MatchEngine.simulateExtraTime() called in phase '${this.phase}' — ` +
          `must call simulateMatch() first`,
      );
    }
    this.phase = 'extra';

    // Extra Time Setup (30 mins = ~7 moments)
    const MOMENTS_COUNT = 7;

    // Update Snapshot for start of ET. ET 1H starts at in-game 90'0"
    // (clockSeconds 5400). We stage `this.currentClockSeconds` /
    // `this.currentPeriod` manually because no `simulateMinute` has
    // run yet — `simulateMatch` left the cache at the 2H injury
    // last-tick value.
    this.time = 90;
    this.currentPeriod = 'extra_time_first_half';
    this.currentClockSeconds = 5400;
    this.homeTeam.updateSnapshot(90, this.homeTactics.pitchWidth);
    this.awayTeam.updateSnapshot(90, this.awayTactics.pitchWidth);
    this.generateSnapshotEvent(90, 5400);

    // [RFC injury-time-2026] ET follows the same phased structure as
    // regular time: bake ONE shared set of 7 moments across 91-120
    // (matching the 30 mins = ~7 moments design density, proportional to
    // 20 moments across 90 mins), then each ET half consumes only the
    // minutes in its own 15-minute span and plays its 0-5 stoppage minutes.
    const etMomentTimes = this.bakeMomentTimes(MOMENTS_COUNT, 91, 120);

    // ET 1st half: kickoff, then 91-105. `clockSeconds: 5400` is
    // the in-game 90'0" — same convention as the 2H kickoff
    // (always 45'0" regardless of 1H stoppage).
    this.events.push({
      minute: 90,
      clockSeconds: 5400,
      type: 'kickoff',
      data: {
        period: 'extra_time',
        homeScore: this.homeScore,
        awayScore: this.awayScore,
      },
    });

    this.resetHalfStats();
    this.currentMomentTimes = etMomentTimes;
    for (let t = 91; t <= 105; t++) {
      this.simulateMinute(t, 'extra_time_first_half', false);
    }

    // ET 1st-half injury time.
    this.extraTimeFirstHalfInjury = MatchEngine.computeInjuryTime(
      this.halfStats,
    );
    this.currentMomentTimes = null;
    for (let i = 1; i <= this.extraTimeFirstHalfInjury; i++) {
      this.simulateMinute(105 + i, 'extra_time_first_half_injury', true);
    }

    // ET 2nd-half kickoff — pushed between the two halves so
    // the wire order is "1H whistle → 2H kickoff → 2H play".
    // Same off-by-one pattern as the regular 2H kickoff: the
    // whistle's `minute` is `105 + N2` (the stoppage-inclusive
    // actual time) but the kickoff is always at in-game 105'0"
    // (clockSeconds 6300), regardless of N2.
    this.events.push({
      minute: 105 + this.extraTimeFirstHalfInjury,
      clockSeconds: (105 + this.extraTimeFirstHalfInjury) * 60,
      type: 'half_time',
      data: {
        period: 'extra_time_half_time',
        homeScore: this.homeScore,
        awayScore: this.awayScore,
        injuryTime: this.extraTimeFirstHalfInjury,
      },
    });
    this.events.push({
      minute: 105,
      clockSeconds: 6300,
      type: 'kickoff',
      data: {
        period: 'extra_time_second_half',
        homeScore: this.homeScore,
        awayScore: this.awayScore,
      },
    });

    // ET 2nd half: 106-120 (re-installing the shared 91-120 moment set).
    this.resetHalfStats();
    this.currentMomentTimes = etMomentTimes;
    for (let t = 106; t <= 120; t++) {
      this.simulateMinute(t, 'extra_time_second_half', false);
    }

    // ET 2nd-half injury time.
    this.extraTimeSecondHalfInjury = MatchEngine.computeInjuryTime(
      this.halfStats,
    );
    this.currentMomentTimes = null;
    for (let i = 1; i <= this.extraTimeSecondHalfInjury; i++) {
      this.simulateMinute(120 + i, 'extra_time_second_half_injury', true);
    }

    // FULL_TIME Event for ET — `minute` carries the stoppage-inclusive
    // clock and `injuryTime` is the sum of both ET halves' stoppage.
    // `simulatePenaltyShootout` (when invoked after) emits a *second*
    // `full_time` event at minute 120 with `isPenalty: true` to mark
    // the shootout result; we deliberately keep that behavior so the
    // FE's "match ended in penalties" path still triggers.
    this.events.push({
      minute: 120 + this.extraTimeSecondHalfInjury,
      clockSeconds: (120 + this.extraTimeSecondHalfInjury) * 60,
      type: 'full_time',
      data: {
        homeScore: this.homeScore,
        awayScore: this.awayScore,
        injuryTime:
          this.extraTimeFirstHalfInjury + this.extraTimeSecondHalfInjury,
      },
    });

    // Finalize player minutes played — accounts for both ET halves'
    // stoppage. Note: if `simulatePenaltyShootout` runs after this,
    // it does not touch player minutes (penalty kicks aren't "play
    // time" for the purposes of `minutesPlayed`).
    this.finalizePlayerMinutes(120 + this.extraTimeSecondHalfInjury);

    this.currentMomentTimes = null;

    return this.events;
  }

  public simulatePenaltyShootout(): MatchEvent[] {
    if (this.phase !== 'extra') {
      throw new Error(
        `MatchEngine.simulatePenaltyShootout() called in phase '${this.phase}' — ` +
          `must call simulateExtraTime() first`,
      );
    }
    this.phase = 'penalties';

    // If `simulateExtraTime()` just emitted an ET `full_time` whistle for the
    // tied score, remove it so the match only has a single true `full_time`
    // event after the shootout decides the winner (and `penalty_start` marks
    // the transition out of extra time instead).
    const prevEvent = this.events[this.events.length - 1];
    if (prevEvent && prevEvent.type === 'full_time' && !prevEvent.data?.isPenalty) {
      this.events.pop();
    }

    const regularHomeScore = this.homeScore;
    const regularAwayScore = this.awayScore;
    const baseMinute = 120 + this.extraTimeSecondHalfInjury;
    const baseClockSeconds = baseMinute * 60;
    const SHOOTOUT_STEP_SECONDS = 30;
    let shootoutStep = 1;

    // Emit narrative opening event before the first kick so the match feed
    // announces the transition from 120 minutes into the penalty shootout.
    this.events.push({
      minute: baseMinute,
      clockSeconds: baseClockSeconds + shootoutStep * SHOOTOUT_STEP_SECONDS,
      type: 'penalty_start',
      phase: MatchPhase.PENALTY_SHOOTOUT,
      data: {
        homeScore: regularHomeScore,
        awayScore: regularAwayScore,
        isShootout: true,
      },
    });

    let homePKScore = 0;
    let awayPKScore = 0;
    let round = 1;

    const homeKickers = this.homeTeam.getOrderedPenaltyShootoutKickers();
    const awayKickers = this.awayTeam.getOrderedPenaltyShootoutKickers();
    const homeGK = this.homeTeam.getGoalkeeper();
    const awayGK = this.awayTeam.getGoalkeeper();

    const getPenaltyScore = (
      player: Player,
      multiplier: number,
      isGK: boolean,
    ) => {
      const attrs = player.attributes;
      if (isGK) {
        return (
          ((attrs.gk_reflexes ?? 10) * 0.45 +
            (attrs.gk_handling ?? 10) * 0.15 +
            (attrs.positioning ?? 10) * 0.15 +
            (attrs.composure ?? 10) * 0.15 +
            (attrs.gk_aerial ?? 10) * 0.1) *
          multiplier
        );
      } else {
        return (
          ((attrs.penalties ?? 10) * 0.55 +
            (attrs.finishing ?? 10) * 0.25 +
            (attrs.composure ?? 10) * 0.2) *
          multiplier
        );
      }
    };

    const resolvePenalty = (
      kicker: TacticalPlayer,
      keeper: TacticalPlayer | undefined,
    ): {
      goal: boolean;
      saved: boolean;
      specialtyContributions?: SpecialtyContribution[];
    } => {
      if (!keeper) return { goal: true, saved: false };
      const kPlayer = kicker.player as Player;
      const gPlayer = keeper.player as Player;

      const kBaseMult = ConditionSystem.calculatePenaltyMultiplier(
        kPlayer.form,
        kPlayer.experience,
      );
      const gBaseMult = ConditionSystem.calculatePenaltyMultiplier(
        gPlayer.form,
        gPlayer.experience,
      );

      const kSpec = getActiveSpecialty(kPlayer);
      const gSpec = getActiveSpecialty(gPlayer);

      const kMultBoosted =
        kSpec?.code === 'COMPOSED'
          ? kBaseMult * (1 + scaleOverrideDelta(OVERRIDE_DELTAS.COMPOSED_PENALTY, kSpec.tier))
          : kBaseMult;

      let gSpecDelta = 0;
      let gScenarioCode: string | undefined;
      if (gSpec?.code === 'WALL') {
        gSpecDelta = scaleOverrideDelta(OVERRIDE_DELTAS.WALL_GK_SAVE, gSpec.tier);
        gScenarioCode = 'MIRACLE_SAVE';
      } else if (gSpec?.code === 'COMPOSED') {
        gSpecDelta = scaleOverrideDelta(OVERRIDE_DELTAS.COMPOSED_GK_CLUTCH, gSpec.tier);
        gScenarioCode = 'CLUTCH_PENALTY_SAVE';
      }
      const gMultBoosted = gBaseMult * (1 + gSpecDelta);

      const baseKickerScore = getPenaltyScore(kPlayer, kBaseMult, false);
      const baseKeeperScore = getPenaltyScore(gPlayer, gBaseMult, true);
      const boostedKickerScore = getPenaltyScore(kPlayer, kMultBoosted, false);
      const boostedKeeperScore = getPenaltyScore(gPlayer, gMultBoosted, true);

      const crn = resolveWithCounterfactual(
        baseKickerScore,
        baseKeeperScore,
        boostedKickerScore,
        boostedKeeperScore,
        DUEL_PROFILES.penalty,
      );

      const rec = new SpecialtyAttributionRecorder();
      if (crn.decisive) {
        if (crn.flippedToWin && kSpec?.code === 'COMPOSED') {
          rec.record(kPlayer, 'shot_penalty', 'shooter', true, 1.0, {
            kind: 'override',
            scenarioCode: 'CLUTCH_PENALTY',
            decisive: true,
          });
        } else if (crn.flippedToLoss && gSpec && gScenarioCode) {
          rec.record(gPlayer, 'gk_save', 'gk', true, 1.0, {
            kind: 'override',
            scenarioCode: gScenarioCode,
            decisive: true,
          });
        }
      }

      // Distinguish a goalkeeper save vs an off-target miss so commentary can
      // credit the keeper accurately. A keeper-specialty flip is always a save;
      // otherwise ~72% of missed shootout penalties are saved by the keeper.
      const saved =
        !crn.won &&
        ((crn.decisive && crn.flippedToLoss) || Math.random() < 0.72);

      return {
        goal: crn.won,
        saved,
        specialtyContributions: rec.snapshot(),
      };
    };

    const emitKick = (
      kicker: TacticalPlayer,
      keeper: TacticalPlayer | undefined,
      res: {
        goal: boolean;
        saved: boolean;
        specialtyContributions?: SpecialtyContribution[];
      },
      team: Team,
      currentRound: number,
    ) => {
      shootoutStep++;
      this.recordPenaltyEvent({
        kicker,
        keeper,
        goal: res.goal,
        saved: res.saved,
        hScore: homePKScore,
        aScore: awayPKScore,
        regularHomeScore,
        regularAwayScore,
        round: currentRound,
        minute: baseMinute,
        clockSeconds: baseClockSeconds + shootoutStep * SHOOTOUT_STEP_SECONDS,
        team,
        specialtyContributions: res.specialtyContributions,
      });
    };

    // Standard 5 rounds
    for (round = 1; round <= 5; round++) {
      // Home team kicks
      const hKicker = homeKickers[(round - 1) % homeKickers.length];
      const hRes = resolvePenalty(hKicker, awayGK);
      if (hRes.goal) homePKScore++;
      emitKick(hKicker, awayGK, hRes, this.homeTeam, round);

      // Check if decided
      if (this.isShootoutDecided(homePKScore, awayPKScore, 5, round, true))
        break;

      // Away team kicks
      const aKicker = awayKickers[(round - 1) % awayKickers.length];
      const aRes = resolvePenalty(aKicker, homeGK);
      if (aRes.goal) awayPKScore++;
      emitKick(aKicker, homeGK, aRes, this.awayTeam, round);

      // Check if decided
      if (this.isShootoutDecided(homePKScore, awayPKScore, 5, round, false))
        break;
    }

    // Sudden Death
    if (homePKScore === awayPKScore) {
      round = 6;
      while (homePKScore === awayPKScore) {
        const hKicker = homeKickers[(round - 1) % homeKickers.length];
        const aKicker = awayKickers[(round - 1) % awayKickers.length];

        let hRes = resolvePenalty(hKicker, awayGK);
        let aRes = resolvePenalty(aKicker, homeGK);

        // Safety valve: guarantee a shootout never exits tied even in the
        // vanishingly rare case of 17 consecutive tied sudden-death rounds.
        if (round >= 22 && hRes.goal === aRes.goal) {
          if (Math.random() < 0.5) {
            hRes = { goal: true, saved: false };
            aRes = { goal: false, saved: Boolean(homeGK) };
          } else {
            hRes = { goal: false, saved: Boolean(awayGK) };
            aRes = { goal: true, saved: false };
          }
        }

        if (hRes.goal) homePKScore++;
        emitKick(hKicker, awayGK, hRes, this.homeTeam, round);

        if (aRes.goal) awayPKScore++;
        emitKick(aKicker, homeGK, aRes, this.awayTeam, round);

        if (homePKScore !== awayPKScore) break;
        round++;
      }
    }

    // Update main score for record keeping (cup & playoff winner checks compare
    // `homeScore > awayScore`, while `regularHomeScore`/`regularAwayScore` are
    // preserved in the `full_time` event payload for match reports).
    this.homeScore = homePKScore;
    this.awayScore = awayPKScore;

    shootoutStep++;
    this.events.push({
      minute: baseMinute,
      clockSeconds: baseClockSeconds + shootoutStep * SHOOTOUT_STEP_SECONDS,
      type: 'full_time',
      phase: MatchPhase.PENALTY_SHOOTOUT,
      data: {
        homeScore: homePKScore,
        awayScore: awayPKScore,
        regularHomeScore,
        regularAwayScore,
        isPenalty: true,
        isShootout: true,
      },
    });

    return this.events;
  }

  /**
   * 获取比赛统计数据
   */
  /**
   * 球队级计数。球员级的同名计数在 `playerMatchStats` 里，但那是一个
   * Map，API 侧要按队汇总还得先拿到阵容；这里直接按队累加，供
   * `getMatchStats().teamCounters` 输出。
   */
  private teamCounters = {
    home: { tackles: 0, interceptions: 0 },
    away: { tackles: 0, interceptions: 0 },
  };

  private sideOf(team: Team): 'home' | 'away' {
    return team === this.homeTeam ? 'home' : 'away';
  }

  public getMatchStats() {
    const totalAttacks = Object.values(this.matchStats.attackTypeStats).reduce(
      (sum, s) => sum + s.attempts,
      0,
    );
    const totalShots = Object.values(this.matchStats.shotTypeStats).reduce(
      (sum, s) => sum + s.attempts,
      0,
    );
    const totalPossession =
      this.matchStats.possessionStats.home +
      this.matchStats.possessionStats.away;

    return {
      // 球队级计数（抢断 / 断球）。API 的球队数据面板读这里。
      teamCounters: {
        home: { ...this.teamCounters.home },
        away: { ...this.teamCounters.away },
      },
      // 进攻类型统计
      attackTypeStats: Object.entries(this.matchStats.attackTypeStats).map(
        ([type, stats]) => ({
          type,
          attempts: stats.attempts,
          attemptsPercent:
            totalAttacks > 0
              ? ((stats.attempts / totalAttacks) * 100).toFixed(1) + '%'
              : '0%',
          shots: stats.shots,
          shotPercent:
            stats.attempts > 0
              ? ((stats.shots / stats.attempts) * 100).toFixed(1) + '%'
              : '0%',
          goals: stats.goals,
          goalRate:
            stats.shots > 0
              ? ((stats.goals / stats.shots) * 100).toFixed(1) + '%'
              : '0%',
        }),
      ),
      // 射门类型统计
      shotTypeStats: Object.entries(this.matchStats.shotTypeStats).map(
        ([type, stats]) => ({
          type,
          attempts: stats.attempts,
          attemptsPercent:
            totalShots > 0
              ? ((stats.attempts / totalShots) * 100).toFixed(1) + '%'
              : '0%',
          goals: stats.goals,
          goalRate:
            stats.attempts > 0
              ? ((stats.goals / stats.attempts) * 100).toFixed(1) + '%'
              : '0%',
          saves: stats.saves,
          saveRate:
            stats.attempts > 0
              ? ((stats.saves / stats.attempts) * 100).toFixed(1) + '%'
              : '0%',
          misses: stats.misses,
          missRate:
            stats.attempts > 0
              ? ((stats.misses / stats.attempts) * 100).toFixed(1) + '%'
              : '0%',
          blocks: stats.blocks,
          blockRate:
            stats.attempts > 0
              ? ((stats.blocks / stats.attempts) * 100).toFixed(1) + '%'
              : '0%',
        }),
      ),
      // 控球统计
      possessionStats: {
        home: this.matchStats.possessionStats.home,
        away: this.matchStats.possessionStats.away,
        homePercent:
          totalPossession > 0
            ? (
                (this.matchStats.possessionStats.home / totalPossession) *
                100
              ).toFixed(1) + '%'
            : '0%',
        awayPercent:
          totalPossession > 0
            ? (
                (this.matchStats.possessionStats.away / totalPossession) *
                100
              ).toFixed(1) + '%'
            : '0%',
      },
      // Per-team foul count. Counts every foul call regardless of
      // card outcome. The processor reads this to populate
      // `MatchTeamStatsEntity.fouls` now that plain fouls no longer
      // emit a `foul` event.
      foulStats: { ...this.matchStats.foulStats },
      summary: {
        totalAttacks,
        totalShots,
        totalGoals: this.homeScore + this.awayScore,
        homeScore: this.homeScore,
        awayScore: this.awayScore,
      },
    };
  }

  /**
   * Finalize minutes played for all players at end of match
   */
  private finalizePlayerMinutes(finalMinute: number) {
    // Build a playerId -> send-off-minute map from the event
    // stream. The engine emits a `red_card` event at the
    // dismissal minute (match.engine.ts:2814-2855 - covers
    // both direct reds and second-yellow reds) but
    // `sendOffPlayer` doesn't store the minute on the player
    // object. Re-derive here so a red-carded player gets
    // credited up to the dismissal minute, not the full 90.
    // The pre-fix behaviour was a starter with red card, no
    // sub event, gets credited with the full 90 minutes
    // which broke starts/sub classification (a 30-min
    // red-carded starter was counted as a full-match start)
    // and skewed the season-level minutes aggregate in
    // PlayerCompetitionStatsEntity.
    const sentOffMinute = new Map<number, number>();
    for (const e of this.events) {
      if (e.type === 'red_card' && e.playerId) {
        // A player can only be sent off once per match, so a
        // plain `set` is correct (no need to min with prior value).
        sentOffMinute.set(e.playerId, e.minute);
      }
    }

    // Update all players who were on the field
    for (const [playerId, stats] of this.playerMatchStats.entries()) {
      if (stats.appearances > 0 && stats.minutesPlayed === 0) {
        // Player was on field but no minutes tracked yet (substituted in)
        // This is handled at substitution time, but handle edge case
        const player = this.findPlayerById(playerId);
        if (player) {
          const entryMinute = player.entryMinute || 0;
          // If the player was sent off, cap at the
          // dismissal minute (otherwise they get full 90
          // even though they left the pitch at minute 30).
          const exitMinute = sentOffMinute.has(playerId)
            ? sentOffMinute.get(playerId)!
            : finalMinute;
          stats.minutesPlayed = exitMinute - entryMinute;
        }
      }
    }

    // Update starting players who played full match.
    // We must SKIP any starter who was sent off (minute 0
    // red card, no sub event) because the earlier loop
    // above already credited them up to the dismissal
    // minute. Without the explicit !sentOffMinute.has
    // check, the second loop would re-set their
    // minutesPlayed to finalMinute (90) and silently
    // overwrite the dismissal-minute cap. The check is on
    // sentOffMinute (not on stats.minutesPlayed) because
    // for a starter sent off at minute 0 the entryMinute-
    // aware loop sets minutesPlayed to 0 - 0 = 0 which
    // still satisfies the outer minutesPlayed === 0 guard
    // - so we'd re-enter this branch and clobber the 0
    // with 90. (The pre-fix code did exactly that, see the
    // test this fix unblocks.)
    for (const team of [this.homeTeam, this.awayTeam]) {
      for (const tp of team.players) {
        const playerId = (tp.player as Player).id;
        const stats = this.playerMatchStats.get(playerId);
        if (
          stats &&
          stats.appearances > 0 &&
          stats.minutesPlayed === 0 &&
          !sentOffMinute.has(playerId)
        ) {
          // True full-match starter (no sub, no send-off):
          // credit the full finalMinute (90+injury, or
          // 120+ET injury).
          stats.minutesPlayed = finalMinute;
        }
      }
    }
  }

  /**
   * Find player by ID across all teams
   */
  private findPlayerById(playerId: number): TacticalPlayer | undefined {
    for (const team of [this.homeTeam, this.awayTeam]) {
      const found = team.players.find(
        (p) => (p.player as Player).id === playerId,
      );
      if (found) return found;
    }
    for (const [, sub] of this.substitutePlayers) {
      if ((sub.player as Player).id === playerId) return sub;
    }
    return undefined;
  }

  /**
   * Get player match stats for all players in the match
   */
  public getPlayerMatchStats(): Array<{
    playerId: number;
    playerName: string;
    teamName: string;
    position: string;
    goals: number;
    assists: number;
    tackles: number;
    shots: number;
    saves: number;
    appearances: number;
    minutesPlayed: number;
    avgContribution: number;
    avgStars: number;
  }> {
    const result: Array<{
      playerId: number;
      playerName: string;
      teamName: string;
      position: string;
      goals: number;
      assists: number;
      tackles: number;
      shots: number;
      saves: number;
      appearances: number;
      minutesPlayed: number;
      avgContribution: number;
      avgStars: number;
    }> = [];

    for (const team of [this.homeTeam, this.awayTeam]) {
      for (const tp of team.players) {
        const player = tp.player as Player;
        const stats = this.playerMatchStats.get(player.id);
        const history = this.playerContributionHistory.get(player.id);
        if (
          stats &&
          (stats.goals > 0 ||
            stats.assists > 0 ||
            stats.tackles > 0 ||
            stats.shots > 0 ||
            stats.saves > 0 ||
            stats.minutesPlayed > 0)
        ) {
          // Calculate averages from history
          let avgContribution = 0;
          let avgStars = 0;
          if (history && history.length > 0) {
            const totalContribution = history.reduce(
              (sum, h) => sum + h.contribution,
              0,
            );
            const totalStars = history.reduce((sum, h) => sum + h.stars, 0);
            avgContribution =
              Math.round((totalContribution / history.length) * 10) / 10;
            avgStars = Math.round(((totalStars / history.length)) * 100) / 100;
          }

          result.push({
            playerId: player.id,
            playerName: player.name,
            teamName: team.name,
            position: tp.positionKey,
            goals: stats.goals,
            assists: stats.assists,
            tackles: stats.tackles,
            shots: stats.shots,
            saves: stats.saves,
            appearances: stats.appearances,
            minutesPlayed: stats.minutesPlayed,
            avgContribution,
            avgStars,
          });
        }
      }
    }

    return result;
  }

  /**
   * Get lane strength averages for the match
   */
  public getLaneStrengthAverages(): {
    home: {
      left: { attack: number; defense: number; possession: number };
      center: { attack: number; defense: number; possession: number };
      right: { attack: number; defense: number; possession: number };
    };
    away: {
      left: { attack: number; defense: number; possession: number };
      center: { attack: number; defense: number; possession: number };
      right: { attack: number; defense: number; possession: number };
    };
  } {
    const avgLaneStrength = (
      history: Array<{
        minute: number;
        laneStrengths: TeamSnapshot['laneStrengths'];
      }>,
    ) => {
      if (history.length === 0) {
        return {
          left: { attack: 0, defense: 0, possession: 0 },
          center: { attack: 0, defense: 0, possession: 0 },
          right: { attack: 0, defense: 0, possession: 0 },
        };
      }

      const totals = {
        left: { attack: 0, defense: 0, possession: 0 },
        center: { attack: 0, defense: 0, possession: 0 },
        right: { attack: 0, defense: 0, possession: 0 },
      };

      for (const snapshot of history) {
        for (const lane of ['left', 'center', 'right'] as const) {
          totals[lane].attack += snapshot.laneStrengths[lane].attack;
          totals[lane].defense += snapshot.laneStrengths[lane].defense;
          totals[lane].possession += snapshot.laneStrengths[lane].possession;
        }
      }

      const count = history.length;
      // Same `/120` fold + 0.2 floor step (.0 / .2 / .4 / .6 / .8) as
      // `Team.updateSnapshot` and `formatLanes` so post-match averages stay on
      // the exact 5-sub-tier grid (uncapped past 20, e.g. 21.2 / 22.4).
      const quantizeAvg = (total: number): number => {
        const avg = total / count / 120;
        if (!Number.isFinite(avg) || avg <= 0) return 0;
        return Math.round(Math.floor((avg + 1e-6) * 5) * 2) / 10;
      };
      return {
        left: {
          attack: quantizeAvg(totals.left.attack),
          defense: quantizeAvg(totals.left.defense),
          possession: quantizeAvg(totals.left.possession),
        },
        center: {
          attack: quantizeAvg(totals.center.attack),
          defense: quantizeAvg(totals.center.defense),
          possession: quantizeAvg(totals.center.possession),
        },
        right: {
          attack: quantizeAvg(totals.right.attack),
          defense: quantizeAvg(totals.right.defense),
          possession: quantizeAvg(totals.right.possession),
        },
      };
    };

    return {
      home: avgLaneStrength(this.laneStrengthHistory.home),
      away: avgLaneStrength(this.laneStrengthHistory.away),
    };
  }

  /**
   * Get complete match report with all details
   */
  public getMatchReport(): {
    matchInfo: {
      homeTeam: string;
      awayTeam: string;
      homeScore: number;
      awayScore: number;
    };
    playerStats: ReturnType<MatchEngine['getPlayerMatchStats']>;
    laneStrengthAverages: ReturnType<MatchEngine['getLaneStrengthAverages']>;
    matchStats: ReturnType<MatchEngine['getMatchStats']>;
    hatTricks: Array<{
      playerId: number;
      playerName: string;
      goals: number;
      minute: number;
    }>;
  } {
    return {
      matchInfo: {
        homeTeam: this.homeTeam.name,
        awayTeam: this.awayTeam.name,
        homeScore: this.homeScore,
        awayScore: this.awayScore,
      },
      playerStats: this.getPlayerMatchStats(),
      laneStrengthAverages: this.getLaneStrengthAverages(),
      matchStats: this.getMatchStats(),
      hatTricks: this.pendingHatTricks,
    };
  }

  private isShootoutDecided(
    hScore: number,
    aScore: number,
    total: number,
    currentRound: number,
    homeJustKicked: boolean,
  ): boolean {
    // Home kicks first in each round. Right after home kicks round R, home has
    // (total - R) kicks left while away still has (total - R + 1) kicks left.
    // After away kicks round R, both sides have (total - R) kicks left.
    const hRemaining = total - currentRound;
    const aRemaining = total - currentRound + (homeJustKicked ? 1 : 0);

    if (hScore > aScore + aRemaining) return true;
    if (aScore > hScore + hRemaining) return true;
    return false;
  }

  private recordPenaltyEvent(params: {
    kicker: TacticalPlayer;
    keeper: TacticalPlayer | undefined;
    goal: boolean;
    saved: boolean;
    hScore: number;
    aScore: number;
    regularHomeScore: number;
    regularAwayScore: number;
    round: number;
    minute: number;
    clockSeconds: number;
    team: Team;
    specialtyContributions?: SpecialtyContribution[];
  }) {
    const p = params.kicker.player as Player;
    const g = params.keeper?.player as Player | undefined;
    this.events.push({
      minute: params.minute,
      clockSeconds: params.clockSeconds,
      type: params.goal ? 'penalty_goal' : 'penalty_miss',
      phase: MatchPhase.PENALTY_SHOOTOUT,
      teamName: params.team.name,
      playerId: p.id,
      ...(g ? { relatedPlayerId: g.id } : {}),
      data: {
        isShootout: true,
        round: params.round,
        isSuddenDeath: params.round > 5,
        saved: params.saved,
        homeScore: params.hScore,
        awayScore: params.aScore,
        regularHomeScore: params.regularHomeScore,
        regularAwayScore: params.regularAwayScore,
      },
      ...(params.specialtyContributions
        ? { specialtyContributions: params.specialtyContributions }
        : {}),
    });
  }

  private processTacticalInstructions(minute: number) {
    const homeScoreStatus: ScoreStatus =
      this.homeScore > this.awayScore
        ? 'leading'
        : this.homeScore === this.awayScore
          ? 'draw'
          : 'trailing';
    const awayScoreStatus: ScoreStatus =
      this.awayScore > this.homeScore
        ? 'leading'
        : this.awayScore === this.homeScore
          ? 'draw'
          : 'trailing';

    this.applyInstructionsForTeam(
      this.homeTeam,
      this.homeInstructions,
      minute,
      homeScoreStatus,
      this.homeInstructionFired,
    );
    this.applyInstructionsForTeam(
      this.awayTeam,
      this.awayInstructions,
      minute,
      awayScoreStatus,
      this.awayInstructionFired,
    );
  }

  /**
   * Decide whether a tactical instruction fires given the team's
   * current score status. Mirrors the frontend's `EventCondition`
   * values: `always` / `leading` / `trailing` / `tied` /
   * `notLeading` / `notTrailing`. `tied` is treated as a synonym of
   * `draw` (the engine's internal `ScoreStatus`).
   */
  private shouldFire(
    condition: EventCondition | undefined,
    status: ScoreStatus,
  ): boolean {
    if (!condition || condition === 'always') return true;
    if (condition === 'leading') return status === 'leading';
    if (condition === 'trailing') return status === 'trailing';
    if (condition === 'tied') return status === 'draw';
    if (condition === 'notLeading') return status !== 'leading';
    if (condition === 'notTrailing') return status !== 'trailing';
    return true;
  }

  private applyInstructionsForTeam(
    team: Team,
    instructions: TacticalInstruction[],
    minute: number,
    scoreStatus: ScoreStatus,
    fired: Set<number>,
  ) {
    // Walk the team's instructions directly (was an `Array.filter`
    // allocation). 90 minutes × 2 teams = 180 calls per match, so
    // even with 0-5 instructions per team the throwaway array
    // churned the GC. For-loop walks in place — `pending` is only
    // referenced inside this function so there's no behavior
    // change.
    //
    // ELIGIBILITY vs TRIGGER — the distinction this loop encodes:
    //   * `ins.minute` is the minute the manager wants the change to
    //     happen *from*. It is not a deadline. Once reached, the
    //     instruction stays pending.
    //   * `condition` is the game state that must hold AT THE MOMENT
    //     IT RUNS. If it does not hold yet, the instruction waits for
    //     the next minute instead of being thrown away.
    // So 「60 分钟落后时换人」 now means "as soon as we are trailing, at
    // or after 60'", not "only if we happen to be trailing exactly at
    // 60'". The old reading silently discarded most queued changes —
    // a manager who queued a trailing sub at 60' in a match they led
    // until 70' got nothing at all, with no feedback.
    //
    // An instruction that has run (or whose action failed) is
    // recorded in `fired` and never revisited, so the change happens
    // at most once.
    const pending: TacticalInstruction[] = [];
    for (let i = 0; i < instructions.length; i++) {
      if (fired.has(i)) continue;
      const ins = instructions[i];
      if (ins.minute > minute) continue;
      if (!this.shouldFire(ins.condition, scoreStatus)) continue;
      fired.add(i);
      pending.push(ins);
    }

    // Two instructions can become due on the same minute (e.g. one
    // queued at 60' and one at 70' that both waited for the same
    // scoreline). Apply them in the order the manager queued them.
    if (pending.length > 1) {
      pending.sort((a, b) => a.minute - b.minute);
    }

    for (const ins of pending) {
      let success = false;

      if (ins.type === 'move') {
        if (
          ins.playerId !== undefined &&
          ins.newPosition &&
          !team.isPositionOccupied(ins.newPosition)
        ) {
          team.movePlayer(ins.playerId, ins.newPosition);
          success = true;
        }
      } else if (ins.type === 'swap') {
        const playerOut = team.players.find(
          (p) => (p.player as Player).id === ins.playerId,
        );
        const subPlayer = this.substitutePlayers.get(ins.newPlayerId);

        // Voluntary-substitution cap (`GAME_SETTINGS.MATCH_MAX_SUBSTITUTIONS`,
        // 3). Only this branch — a manager-queued `swap` — consumes quota;
        // `checkAndGenerateInjury` may still replace a player past the limit
        // because an injury sub is forced, not chosen. A rejected swap is a
        // silent no-op, matching how a `move` onto an occupied slot behaves.
        const subQuotaLeft =
          team.activeSubstitutions < GAME_SETTINGS.MATCH_MAX_SUBSTITUTIONS;

        if (subPlayer && playerOut && subQuotaLeft) {
          const playerOutName = (playerOut.player as Player).name;
          const playerInName = (subPlayer.player as Player).name;

          // Track player stats for substitution
          const playerOutId = (playerOut.player as Player).id;
          const playerInId = (subPlayer.player as Player).id;

          // Update minutes played for player going out
          const outStats = this.playerMatchStats.get(playerOutId);
          if (outStats) {
            outStats.minutesPlayed += minute - (playerOut.entryMinute || 0);
          }

          // Initialize stats for player coming in
          let inStats = this.playerMatchStats.get(playerInId);
          if (!inStats) {
            inStats = {
              goals: 0,
              assists: 0,
              tackles: 0,
              shots: 0,
              saves: 0,
              appearances: 1,
              minutesPlayed: 0,
              contributionSum: 0,
              contributionCount: 0,
              starsSum: 0,
            };
            this.playerMatchStats.set(playerInId, inStats);
            this.playerContributionHistory.set(playerInId, []);
          } else {
            inStats.appearances++;
          }

          team.substitutePlayer(ins.playerId, subPlayer);
          subPlayer.entryMinute = minute; // Set entry minute
          team.activeSubstitutions++; // Consume one voluntary-substitution slot
          // The body is now on the pitch: drop them from the available
          // bench so a later injury cannot introduce the same player a
          // second time.
          this.substitutePlayers.delete(ins.newPlayerId);

          (ins as any).playerInName = playerInName;
          (ins as any).playerOutName = playerOutName;
          success = true;
        }
      } else if (ins.type === 'position_swap') {
        const playerA = team.players.find(
          (p) => (p.player as Player).id === ins.playerId,
        );
        const playerB = team.players.find(
          (p) => (p.player as Player).id === ins.newPlayerId,
        );

        if (playerA && playerB && !playerA.isSentOff && !playerB.isSentOff) {
          const tempPos = playerA.positionKey;
          playerA.positionKey = playerB.positionKey;
          playerB.positionKey = tempPos;

          // 重新缓存两个球员在新位置的贡献值
          AttributeCalculator.preCachePlayerContributions(
            playerA.player as Player,
            playerA.positionKey,
          );
          AttributeCalculator.preCachePlayerContributions(
            playerB.player as Player,
            playerB.positionKey,
          );

          success = true;
        }
      } else if (ins.type === 'tactic_change') {
        const tactics = this.getTacticsForTeam(team);
        const previousDefensiveLine = tactics.defensiveLine;
        const previousPitchWidth = tactics.pitchWidth;
        let changed = false;

        if (ins.defensiveLine && ins.defensiveLine !== tactics.defensiveLine) {
          tactics.defensiveLine = ins.defensiveLine;
          changed = true;
        }
        if (ins.pitchWidth && ins.pitchWidth !== tactics.pitchWidth) {
          tactics.pitchWidth = ins.pitchWidth;
          changed = true;
        }

        if (changed) {
          (ins as any).previousDefensiveLine = previousDefensiveLine;
          (ins as any).previousPitchWidth = previousPitchWidth;
          (ins as any).appliedDefensiveLine = tactics.defensiveLine;
          (ins as any).appliedPitchWidth = tactics.pitchWidth;
          success = true;
        }
      }

      if (success) {
        this.events.push({
          minute,
          clockSeconds: this.currentClockSeconds,
          type: ins.type === 'swap' ? 'substitution' : 'tactical_change',
          teamName: team.name,
          playerId: ins.type === 'swap' ? ins.newPlayerId : ins.playerId,
          data: ins,
        });
        team.updateSnapshot(this.time, this.getTacticsForTeam(team).pitchWidth); // Immediate re-calculation
        // Emit a snapshot event for player swaps and tactical shape changes
        // (`tactic_change`) so the pitch overlay immediately reflects the new
        // defensive line / lane strengths. Position re-shuffles (`move` /
        // `position_swap`) stay lightweight.
        if (ins.type === 'swap' || ins.type === 'tactic_change') {
          this.generateSnapshotEvent(this.time);
        }
      }
    }
  }

  private getPlayerById(team: Team, id: number): Player | undefined {
    return team.players.find((p) => (p.player as Player).id === id)?.player;
  }

  private getPlayerAtPos(team: Team, pos: string): Player | undefined {
    return team.players.find((p) => p.positionKey === pos)?.player;
  }

  private static mirrorLane(lane: Lane): Lane {
    if (lane === 'left') return 'right';
    if (lane === 'right') return 'left';
    return 'center';
  }

  private simulateKeyMoment() {
    this.changeLane();

    // Reset the push-duel state at the start of each sequence.
    this.pushDuelAttacker = null;
    this.pushDuelDefender = null;
    this.pushDuelMarginal = {
      attackerComposite: null,
      defenderComposite: null,
      marginal: 0,
    };

    // Specialty v3: Track C (Negative) & Track A (Proactive Signature) upgrade
    // this key-moment slot into a specialty-driven sequence so total match
    // attack volume stays strictly conserved (no goal inflation).
    const liveWeightW = this.specialtyBudget.computeEffectiveWeight(
      this.homeTeam.players,
      this.awayTeam.players,
    );
    if (liveWeightW > 0 && this.time > 0) {
      const negProb = this.specialtyBudget.getNegativePerMomentProb(
        liveWeightW,
        getWeatherGlobalNegMult(this.weather),
        20,
      );
      if (Math.random() < negProb && this.executeNegativeSpecialtyEvent()) {
        return;
      }

      const proProb = this.specialtyBudget.getProactivePerMomentProb(
        liveWeightW,
        this.time,
        20,
      );
      if (Math.random() < proProb && this.executeProactiveSpecialtyEvent()) {
        return;
      }
    }

    // Step 1: Foul Check (与每分钟独立 foul 同步减半，总犯规 ~8-9 次/场)
    if (Math.random() < 0.15) {
      this.resolveFoul();
      return; // Foul interrupts the play
    }

    // Step 1b: General injury check - represents muscle strain/joint issues during play
    this.checkAndGenerateInjury(this.homeTeam, 'other');
    this.checkAndGenerateInjury(this.awayTeam, 'other');

    // Step 2: Midfield Battle (Possession) — lane strengths × tactic × defensive-line compression
    const homeControl =
      this.homeTeam.calculateLaneStrength(this.currentLane, 'possession') *
      this.homeTeam.style.possessionControl *
      DEFENSIVE_LINE_MODIFIERS[this.homeTactics.defensiveLine].possessionMult;
    const awayControl =
      this.awayTeam.calculateLaneStrength(
        MatchEngine.mirrorLane(this.currentLane),
        'possession',
      ) *
      this.awayTeam.style.possessionControl *
      DEFENSIVE_LINE_MODIFIERS[this.awayTactics.defensiveLine].possessionMult;

    const midfieldProbability = duelProbability(
      homeControl,
      awayControl,
      DUEL_PROFILES.midfield,
    );
    const homeWinsPossession = Math.random() < midfieldProbability;

    this.possessionTeam = homeWinsPossession ? this.homeTeam : this.awayTeam;
    this.defendingTeam = homeWinsPossession ? this.awayTeam : this.homeTeam;
    if (!homeWinsPossession) {
      this.currentLane = MatchEngine.mirrorLane(this.currentLane);
    }
    const midfieldLane = this.currentLane;

    // Step 2b: Injury check for midfield battle
    this.checkAndGenerateInjury(this.defendingTeam, 'tackle');

    // Step 3: Select Attack Type (based on lane)
    const attackType = this.selectAttackType(this.currentLane);

    let attPower = this.possessionTeam.calculateLaneStrength(
      this.currentLane,
      'attack',
    );
    let defPower = this.defendingTeam.calculateLaneStrength(
      MatchEngine.mirrorLane(this.currentLane),
      'defense',
    );

    if (this.freshPossession) {
      this.freshPossession = false;
    }

    // Step 4: Attack Push (Attack vs Defense)
    let pushSuccess = false;
    let pushProbability = 0;
    let preSelectedShooter: TacticalPlayer | null = null;
    let preSelectedPasser: TacticalPlayer | null = null;
    let interceptTriggered = false;
    let interceptCounterBonus = 0;
    let effectiveAttPower = 0;
    let effectiveDefPower = 0;
    const specialtyRecorder = new SpecialtyAttributionRecorder();

    if (attackType !== AttackType.LONG_SHOT) {
      preSelectedShooter = this.selectShooter(this.possessionTeam, {
        phase: this.freshPossession ? 'counter' : 'normal',
        attackType,
      });
      const passAssistType =
        attackType === AttackType.CROSS ? 'CROSS' : 'OTHER';
      preSelectedPasser = this.selectAssist(
        this.possessionTeam,
        preSelectedShooter,
        passAssistType,
      );

      effectiveAttPower = attPower * this.possessionTeam.style.pushPower;
      effectiveDefPower = defPower;

      // 战术维度加成：防线高度 → 攻守强度修正
      const attDefConfig = this.getTacticsForTeam(this.possessionTeam);
      const defDefConfig = this.getTacticsForTeam(this.defendingTeam);

      const attDefMult =
        DEFENSIVE_LINE_MODIFIERS[attDefConfig.defensiveLine].attackMult;
      const defDefMult =
        DEFENSIVE_LINE_MODIFIERS[defDefConfig.defensiveLine].defenseMult;

      effectiveAttPower *= attDefMult;
      effectiveDefPower *= defDefMult;

      // 宽度空间反制（分路对称）：
      // - 拉宽阵型在边路面对低位铁桶或收窄防线时有效拉扯边路防守间距；
      // - 收窄阵型在中路面对拉宽对手时抓对方中路空虚。
      if (
        attDefConfig.pitchWidth === PitchWidth.WIDE &&
        this.currentLane !== 'center' &&
        (defDefConfig.defensiveLine === DefensiveLine.LOW ||
          defDefConfig.pitchWidth === PitchWidth.NARROW)
      ) {
        effectiveAttPower *= 1.05;
      } else if (
        attDefConfig.pitchWidth === PitchWidth.NARROW &&
        this.currentLane === 'center' &&
        defDefConfig.pitchWidth === PitchWidth.WIDE
      ) {
        effectiveAttPower *= 1.05;
      }

      const defStyle = this.defendingTeam.style;
      const MAX_COUNTER_BONUS = 0.28;
      const rawDefPowerForIntercept = defPower;
      const rawAttPowerForIntercept =
        attPower * this.possessionTeam.style.pushPower;
      const defRatio =
        rawDefPowerForIntercept / Math.max(rawAttPowerForIntercept, 1e-3);

      // Step 4a: 推进攻防对决（先判推进成败；推进被防住后再判定是否打成转换反击）
      this.pushDuelAttacker = this.pickPlayerBySlotWeight(
        this.possessionTeam,
        PUSH_ATTACKER_WEIGHT[this.currentLane],
      );
      this.pushDuelDefender = this.pickPlayerBySlotWeight(
        this.defendingTeam,
        PUSH_DEFENDER_WEIGHT[this.currentLane],
      );
      this.pushDuelMarginal = this.computePushMarginal(
        this.pushDuelAttacker,
        this.pushDuelDefender,
      );

      // v3 Track B CRN on Push Duel (DRIBBLER on DRIBBLE vs TACKLER on defense)
      const baseAtt = effectiveAttPower * (1 + this.pushDuelMarginal.marginal);
      const baseDef = effectiveDefPower;
      let boostedAtt = baseAtt;
      let boostedDef = baseDef;

      const atkPlayer = this.pushDuelAttacker?.player as Player | undefined;
      const defPlayer = this.pushDuelDefender?.player as Player | undefined;
      const atkSpec = getActiveSpecialty(atkPlayer);
      const defSpec = getActiveSpecialty(defPlayer);

      if (attackType === AttackType.DRIBBLE && atkSpec?.code === 'DRIBBLER') {
        boostedAtt *=
          1 + scaleOverrideDelta(OVERRIDE_DELTAS.DRIBBLER_PUSH, atkSpec.tier);
      }
      if (defSpec?.code === 'TACKLER') {
        boostedDef *=
          1 +
          scaleOverrideDelta(OVERRIDE_DELTAS.TACKLER_PUSH_DEF, defSpec.tier);
      }

      const pushCrn = resolveWithCounterfactual(
        baseAtt,
        baseDef,
        boostedAtt,
        boostedDef,
        DUEL_PROFILES.push,
      );
      pushProbability = Math.max(0.01, Math.min(0.99, pushCrn.pWithSpec));
      pushSuccess = pushCrn.won;

      const attSide = this.sideOf(this.possessionTeam);
      const defSide = this.sideOf(this.defendingTeam);

      if (
        pushCrn.flippedToWin &&
        atkPlayer &&
        atkSpec?.code === 'DRIBBLER' &&
        this.specialtyBudget.canEmitOverride(attSide)
      ) {
        this.specialtyBudget.recordOverride(attSide);
        specialtyRecorder.record(atkPlayer, 'push_dribble', 'attacker', false, 1.0, {
          kind: 'override',
          scenarioCode: 'DRIBBLE_BREAKTHROUGH',
          decisive: true,
        });
      } else if (
        !pushSuccess &&
        pushCrn.flippedToLoss &&
        defPlayer &&
        defSpec?.code === 'TACKLER' &&
        this.specialtyBudget.canEmitOverride(defSide)
      ) {
        // TACKLER flipped push into a decisive stop -> emit visible turnover event
        this.specialtyBudget.recordOverride(defSide);
        this.teamCounters[defSide].tackles++;
        const dStats = this.playerMatchStats.get(defPlayer.id);
        if (dStats) dStats.tackles++;
        const tRec = new SpecialtyAttributionRecorder();
        tRec.record(defPlayer, 'push_tackle', 'tackler', true, 1.0, {
          kind: 'override',
          scenarioCode: 'LAST_DITCH_TACKLE',
          decisive: true,
        });
        this.events.push({
          minute: this.time,
          clockSeconds: this.currentClockSeconds,
          type: 'turnover',
          teamName: this.defendingTeam.name,
          playerId: atkPlayer?.id,
          relatedPlayerId: defPlayer.id,
          lane: this.currentLane,
          data: {
            via: 'tackle',
            lane: this.currentLane,
            playerName: atkPlayer?.name,
            defenderName: defPlayer.name,
            tacklerName: defPlayer.name,
          },
          specialtyContributions: tRec.snapshot(),
        });
        const temp = this.possessionTeam;
        this.possessionTeam = this.defendingTeam;
        this.defendingTeam = temp;
        this.freshPossession = true;
        return;
      }

      if (pushSuccess) {
        this.checkAndGenerateInjury(this.possessionTeam, 'sprint');
      } else {
        // Step 4b: 推进失败 → 转换反击判定（方案 A）
        // 触发率取决于防守方反击倾向 × 原进攻方后防覆盖缺口（高位防线的反击易伤留在下方 interceptCounterBonus，避免双重惩罚）
        const attBacklineCoverage = calculateBacklineCoverage(
          this.possessionTeam,
        );
        const attBacklineDeficit = Math.max(
          0,
          BACKLINE_COVERAGE_CONFIG.minSafeCoverage - attBacklineCoverage,
        );
        const transitionCounterChance =
          defStyle.interceptChance <= 0
            ? 0
            : Math.min(
                TRANSITION_COUNTER_CONFIG.maxChance,
                Math.max(
                  0.02,
                  (TRANSITION_COUNTER_CONFIG.baseChance +
                    attBacklineDeficit *
                      TRANSITION_COUNTER_CONFIG.deficitBonusPerPoint) *
                    defStyle.interceptChance,
                ),
              );

        if (Math.random() < transitionCounterChance) {
          interceptTriggered = true;

          const interceptor =
            this.pushDuelDefender ??
            this.pickPlayerBySlotWeight(
              this.defendingTeam,
              PUSH_DEFENDER_WEIGHT[this.currentLane],
            );

          // 球权已反转为转换反击，清空原推进对决双人引用，避免后续事件与抢断统计错位
          this.pushDuelAttacker = null;
          this.pushDuelDefender = null;
          this.pushDuelMarginal = {
            attackerComposite: null,
            defenderComposite: null,
            marginal: 0,
          };

          this.teamCounters[this.sideOf(this.defendingTeam)].interceptions++;

          const temp = this.possessionTeam;
          this.possessionTeam = this.defendingTeam;
          this.defendingTeam = temp;
          this.currentLane = MatchEngine.mirrorLane(this.currentLane);

          // v3: credit TACKLER if the interceptor holds TACKLER
          let interceptorSpecContrib: SpecialtyContribution[] | undefined;
          if (interceptor) {
            const iPlayer = interceptor.player as Player;
            const iSpec = getActiveSpecialty(iPlayer);
            if (iSpec?.code === 'TACKLER') {
              const iRec = new SpecialtyAttributionRecorder();
              iRec.record(iPlayer, 'intercept_counter', 'tackler', true, 1.0, {
                kind: 'signature',
                scenarioCode: 'CLEAN_INTERCEPT_COUNTER',
              });
              interceptorSpecContrib = iRec.snapshot();
            }
          }

          this.events.push({
            minute: this.time,
            clockSeconds: this.currentClockSeconds,
            type: 'turnover',
            teamName: this.possessionTeam.name,
            relatedPlayerId: interceptor
              ? (interceptor.player as Player).id
              : undefined,
            lane: this.currentLane,
            data: {
              via: 'intercept',
              counterAttacking: true,
              lane: this.currentLane,
              defenderName: interceptor
                ? (interceptor.player as Player).name
                : null,
              tacklerName: interceptor
                ? (interceptor.player as Player).name
                : null,
            },
            ...(interceptorSpecContrib
              ? { specialtyContributions: interceptorSpecContrib }
              : {}),
          });

          const newAttPower = this.possessionTeam.calculateLaneStrength(
            this.currentLane,
            'attack',
          );
          const rawNewDefPower = this.defendingTeam.calculateLaneStrength(
            MatchEngine.mirrorLane(this.currentLane),
            'defense',
          );
          attPower = newAttPower;
          defPower = rawNewDefPower;

          const newDefConfig = this.getTacticsForTeam(this.defendingTeam);
          const newAttDefConfig = this.getTacticsForTeam(this.possessionTeam);
          const newAttDefMult =
            DEFENSIVE_LINE_MODIFIERS[newAttDefConfig.defensiveLine].attackMult;
          const newDefDefMult =
            DEFENSIVE_LINE_MODIFIERS[newDefConfig.defensiveLine].defenseMult;

          effectiveAttPower =
            newAttPower * newAttDefMult * this.possessionTeam.style.pushPower;
          effectiveDefPower = rawNewDefPower * newDefDefMult;

          const oppDefVuln =
            DEFENSIVE_LINE_MODIFIERS[newDefConfig.defensiveLine]
              .counterVulnDelta;
          const defRatioExtra = Math.max(0, defRatio - 0.9) * 0.1;
          interceptCounterBonus = Math.min(
            MAX_COUNTER_BONUS,
            Math.max(
              0.02,
              (0.06 + oppDefVuln + defRatioExtra) * defStyle.counterBonus,
            ),
          );

          pushSuccess = true;
          this.freshPossession = false;
        } else {
          const temp = this.possessionTeam;
          this.possessionTeam = this.defendingTeam;
          this.defendingTeam = temp;
          this.freshPossession = true;
        }
      }
    }

    // Step 5: Shot attempt
    let shotResult: 'goal' | 'save' | 'blocked' | 'miss' | 'no_shot' =
      'no_shot';
    let shooter: TacticalPlayer | null = null;
    let assistPlayer: TacticalPlayer | null = null;
    let gkRating = 0;
    let shotType: ShotType = ShotType.NORMAL;
    let shotVariance = 0;

    // 远射：直接起脚，不经过推进
    if (attackType === AttackType.LONG_SHOT) {
      shooter = this.selectLongShotShooter(this.possessionTeam);
      this.pushDuelAttacker = shooter;
      this.pushDuelDefender = null;
      this.pushDuelMarginal = {
        attackerComposite: shooter
          ? this.getOffensiveComposite(shooter.player as Player)
          : null,
        defenderComposite: null,
        marginal: 0,
      };
      if (shooter) {
        const player = shooter.player as Player;
        shotType = ShotType.LONG_SHOT;
        const shooterCond =
          this.possessionTeam.getPlayerConditionMultiplier(player);
        shotVariance = Math.random();
        const baseShoot =
          this.calculateLongShotRating(player) *
          shooterCond *
          this.possessionTeam.morale.conversionMult *
          (0.8 + shotVariance * 0.4);

        const gk = this.defendingTeam.getGoalkeeper();
        gkRating = gk ? this.defendingTeam.getSnapshot()?.gkRating || 100 : 100;

        const outcome = this.resolveShotWithV3Overrides(
          shooter,
          gk,
          shotType,
          baseShoot,
          gkRating,
          this.possessionTeam,
          this.defendingTeam,
          this.currentLane,
          specialtyRecorder,
          true,
        );
        shotResult = outcome.shotResult;

        if (Math.random() < 0.65) {
          assistPlayer = this.selectAssist(
            this.possessionTeam,
            shooter,
            'OTHER',
          );
        }
      }
    } else if (pushSuccess) {
      // 防线覆盖度（按防守方在场后卫/后腰人数计算，与强弱队绝对数值解耦）
      const defCoverage = calculateBacklineCoverage(this.defendingTeam);
      const coverageDeficit = Math.max(
        0,
        BACKLINE_COVERAGE_CONFIG.minSafeCoverage - defCoverage,
      );
      const offsideCoverageFactor = Math.min(
        1,
        defCoverage / BACKLINE_COVERAGE_CONFIG.minSafeCoverage,
      );

      // 防线高度造越位判定：对直塞 / 反击单刀最有效，盘带突破与远射不会越位；
      // 后防人数不足 3.0 时造越位协同按覆盖度比例衰减（0 后卫无法造越位）。
      const defTacticsConfig = this.getTacticsForTeam(this.defendingTeam);
      const offsideBase =
        DEFENSIVE_LINE_MODIFIERS[defTacticsConfig.defensiveLine].offsideProb;
      let offsideTypeMult = 0;
      if (interceptTriggered) {
        offsideTypeMult = 1.2;
      } else if (attackType === AttackType.THROUGH_PASS) {
        offsideTypeMult = 1.5;
      } else if (
        attackType === AttackType.SHORT_PASS ||
        attackType === AttackType.CROSS
      ) {
        offsideTypeMult = 0.5;
      }
      if (
        offsideTypeMult > 0 &&
        offsideCoverageFactor > 0 &&
        Math.random() < offsideBase * offsideTypeMult * offsideCoverageFactor
      ) {
        const offsideTarget = interceptTriggered
          ? this.selectShooter(this.possessionTeam, {
              phase: 'counter',
              attackType,
            })
          : preSelectedShooter;
        const offsidePlayer = offsideTarget?.player as Player | undefined;
        this.events.push({
          minute: this.time,
          clockSeconds: this.currentClockSeconds,
          type: 'offside',
          teamName: this.possessionTeam.name,
          teamId: this.possessionTeam.teamId,
          playerId: offsidePlayer?.id,
          lane: this.currentLane,
          data: {
            playerName: offsidePlayer?.name ?? null,
            lane: this.currentLane,
            defensiveLine: defTacticsConfig.defensiveLine,
          },
        });
        const temp = this.possessionTeam;
        this.possessionTeam = this.defendingTeam;
        this.defendingTeam = temp;
        this.freshPossession = true;
        return;
      }

      if (interceptTriggered) {
        // 断球反击射门形状：偏向快攻单刀 / 禁区抽射 / 补射
        const counterRoll = Math.random();
        shotType =
          counterRoll < 0.32
            ? ShotType.ONE_ON_ONE
            : counterRoll < 0.8
              ? ShotType.NORMAL
              : ShotType.REBOUND;
        shooter = this.selectShooter(this.possessionTeam, {
          phase: 'counter',
          shotType: shotType,
          attackType,
        });
        const counterAssistType =
          attackType === AttackType.CROSS ? 'CROSS' : 'OTHER';
        preSelectedPasser = shooter
          ? this.selectAssist(this.possessionTeam, shooter, counterAssistType)
          : null;
      } else {
        shotType = this.selectShotType(
          attackType,
          defTacticsConfig.pitchWidth,
        );
        shooter = preSelectedShooter;
      }

      // 防线人数空虚联动：后防覆盖度 < 3.0 时，推进成功后更容易获得无人盯防单刀
      if (coverageDeficit > 0 && shotType !== ShotType.ONE_ON_ONE) {
        const upgradeProb =
          coverageDeficit * BACKLINE_COVERAGE_CONFIG.oneOnOneUpgradePerDeficit;
        if (Math.random() < upgradeProb) {
          shotType = ShotType.ONE_ON_ONE;
        }
      }

      // v3 Track B pre-shot 1v1 interruption: SPEEDSTER GK sweeper or SPEEDSTER DEF recovery
      if (shooter && shotType === ShotType.ONE_ON_ONE) {
        const defSide = this.sideOf(this.defendingTeam);
        const counterSpeedster = findCounterSpecialist(
          this.defendingTeam,
          ['SPEEDSTER'],
          MatchEngine.mirrorLane(this.currentLane),
          true,
        );
        if (counterSpeedster && this.specialtyBudget.canEmitOverride(defSide)) {
          const isGk = counterSpeedster.roleGroup === 'GK';
          const baseProb = isGk
            ? OVERRIDE_DELTAS.SPEEDSTER_GK_SWEEP_PROB
            : OVERRIDE_DELTAS.SPEEDSTER_DEF_RECOVERY_PROB;
          const prob = baseProb * getTierTriggerWeight(counterSpeedster.tier);
          if (Math.random() < prob) {
            this.specialtyBudget.recordOverride(defSide);
            const shooterPlayer = shooter.player as Player;
            const cRec = new SpecialtyAttributionRecorder();
            const scenarioCode = isGk ? 'SWEEPER_INTERCEPT' : 'RECOVERY_TACKLE';
            cRec.record(
              counterSpeedster.player,
              isGk ? 'gk_sweep' : 'def_recovery',
              isGk ? 'gk' : 'tackler',
              true,
              1.0,
              {
                kind: 'override',
                scenarioCode,
                decisive: true,
                partnerPlayerId: shooterPlayer.id,
              },
            );
            this.events.push({
              minute: this.time,
              clockSeconds: this.currentClockSeconds,
              type: 'turnover',
              teamName: this.defendingTeam.name,
              playerId: shooterPlayer.id,
              relatedPlayerId: counterSpeedster.player.id,
              lane: this.currentLane,
              data: {
                via: isGk ? 'sweeper' : 'recovery',
                lane: this.currentLane,
                playerName: shooterPlayer.name,
                defenderName: counterSpeedster.player.name,
                tacklerName: counterSpeedster.player.name,
              },
              specialtyContributions: cRec.snapshot(),
            });
            return;
          }
        }
      }

      if (shooter) {
        const player = shooter.player as Player;
        let rawShootRating = 0;

        switch (shotType) {
          case ShotType.HEADER:
            rawShootRating = this.calculateHeaderRating(player);
            this.checkAndGenerateInjury(this.possessionTeam, 'jump');
            break;
          case ShotType.ONE_ON_ONE:
            rawShootRating = this.calculateOneOnOneRating(player);
            break;
          case ShotType.REBOUND:
            rawShootRating = this.calculateReboundRating(player);
            break;
          case ShotType.NORMAL:
          default:
            rawShootRating = this.calculateShootRating(player);
        }

        if (interceptTriggered && interceptCounterBonus > 0) {
          rawShootRating *= 1 + interceptCounterBonus;
        }

        if (coverageDeficit > 0) {
          rawShootRating *=
            1 +
            coverageDeficit *
              BACKLINE_COVERAGE_CONFIG.shotRatingBonusPerDeficit;
        }

        // 传球手质量联动（仅在存在合法助攻手时生效）：
        // - 边路传中（CROSS）：边路助攻手的 passing 决定传中落点质量，叠加双翼战术加成；
        // - 中路直塞（THROUGH_PASS）：中场/前腰的 passing 决定直塞穿透质量。
        // 这样无边路球员强行选「双翼齐飞」吃不到传中质量红利，而专精边锋/组织核心有真实回报。
        if (!interceptTriggered && preSelectedPasser) {
          const passerPassing =
            (preSelectedPasser.player as Player).attributes.passing ?? 12;
          if (attackType === AttackType.CROSS) {
            const deliveryMult =
              1 + Math.max(-0.1, Math.min(0.14, (passerPassing - 12) * 0.015));
            rawShootRating *=
              deliveryMult * this.possessionTeam.style.crossShotBonus;
          } else if (attackType === AttackType.THROUGH_PASS) {
            const deliveryMult =
              1 + Math.max(-0.08, Math.min(0.12, (passerPassing - 12) * 0.012));
            rawShootRating *= deliveryMult;
          }
        }

        rawShootRating *=
          this.possessionTeam.getPlayerConditionMultiplier(player);

        if (this.possessionTeam.morale.conversionMult !== 1) {
          rawShootRating *= this.possessionTeam.morale.conversionMult;
        }

        shotVariance = Math.random();
        const baseShootRating = rawShootRating * (0.75 + shotVariance * 0.5);

        const gk = this.defendingTeam.getGoalkeeper();
        gkRating = gk ? this.defendingTeam.getSnapshot()?.gkRating || 100 : 100;

        if (shotType === ShotType.HEADER) {
          assistPlayer = preSelectedPasser;
        } else if (shotType === ShotType.REBOUND) {
          assistPlayer = null;
        } else if (Math.random() < 0.65) {
          assistPlayer = preSelectedPasser;
        }

        const outcome = this.resolveShotWithV3Overrides(
          shooter,
          gk,
          shotType,
          baseShootRating,
          gkRating,
          this.possessionTeam,
          this.defendingTeam,
          this.currentLane,
          specialtyRecorder,
          false,
        );
        shotResult = outcome.shotResult;
      } else {
        shotResult = 'blocked';
      }
    }

    // Record the complete attack sequence as ONE event
    // Attacker used as the event actor for turnover / miss-without-shot cases
    // (shot?.shooter is null when the push fails, so without this the event
    // would have no playerId).
    //
    // Both `attacker` and `defender` are now sourced from the
    // push-phase picker (`this.pushDuelAttacker` / `this.pushDuelDefender`),
    // which the engine populated earlier in this same
    // `simulateKeyMoment` call. The two cases are:
    //   - normal push duel: attacker = the slot-weighted pusher;
    //     defender = the slot-weighted marker;
    //   - LONG_SHOT:        attacker = the long-shot shooter (still
    //                        credited as the player who initiated);
    //                        defender = null (no 1-v-1 to win);
    //   - interceptTriggered: same LONG_SHOT shape — the pickers were
    //                        skipped, both stay null.
    // Using the same source for both the event payload and the
    // `tackles` counter below keeps the two perfectly aligned
    // (previously the defender here was an independent uniform-random
    // pick, so the credit could disagree with the event's named
    // tackler).
    const attacker: TacticalPlayer | null =
      this.pushDuelAttacker ?? shooter ?? preSelectedShooter;
    const defender: TacticalPlayer | null = this.pushDuelDefender;
    const attackingSide: 'home' | 'away' = interceptTriggered
      ? homeWinsPossession
        ? 'away'
        : 'home'
      : homeWinsPossession
        ? 'home'
        : 'away';

    this.recordAttackSequence({
      lane: this.currentLane,
      midfieldLane,
      attackingSide,
      attackType: attackType,
      midfieldBattle: {
        homeStrength: homeControl,
        awayStrength: awayControl,
        winner: homeWinsPossession ? 'home' : 'away',
        // home-perspective probability (0..1) — accumulated into the
        // attacker's laneCounters.midfieldProbabilitySum by
        // processAttackSequence so the FE's Possession Share panel can
        // read the engine's expected rate instead of empirical counts.
        probability: midfieldProbability,
      },
      attackPush: {
        attackPower: attPower,
        defensePower: defPower,
        success: pushSuccess,
        attackingPlayer: attacker,
        defendingPlayer: defender,
        // attacker-perspective probability (0..1) — accumulated into
        // laneCounters.pushProbabilitySum for the FE's Push Success Rate
        // panel. Distinct from `success` (the sampled boolean) so the
        // panel rate stays stable across small samples.
        probability: pushProbability,
        // Push-duel marginal triple. The marginal folds the
        // attacker-vs-defender composite skill differential into the
        // team-level push probability (capped at ±0.1). `null` on
        // either composite means the picker couldn't find a
        // candidate for that side (e.g. an exotic formation with
        // no eligible slot in the table) — FE should treat both
        // nulls as "no duel happened" and skip the marginal display.
        attackerComposite: this.pushDuelMarginal.attackerComposite,
        defenderComposite: this.pushDuelMarginal.defenderComposite,
        playerMarginal: this.pushDuelMarginal.marginal,
      },
      shot:
        shotResult === 'no_shot'
          ? null
          : {
              result: shotResult,
              shotType: shotType,
              shooter: shooter,
              assist: assistPlayer,
              // shotQuality is the per-shot perturbation on a 0-100
              // scale (derived from the same noise the goal-probability
              // duel saw). It is NOT the same as finalShootRating,
              // which is the player-skill-dominated 0-300+ input to
              // duel.ts. The pre-fix wire value `shootRating` carried
              // finalShootRating, which made the FE quality thresholds
              // (>= 60 / >= 80) trigger on virtually every real shot
              // and made the EventBubble show numbers like 160 that
              // read like player attributes, not shot quality.
              shotQuality: Math.round(shotVariance * 100),
              gkRating: gkRating,
            },
      // RFC 0003 — hand the recorder to the emit path. Empty
      // when no specialty fired (~90% of events); the snapshot
      // is `undefined` in that case so the field is omitted
      // from the wire payload entirely.
      specialtyRecorder,
    });

    // Specialty v3: POACHER post-shot rebound chain on open-play save/blocked
    if (
      (shotResult === 'save' || shotResult === 'blocked') &&
      shooter &&
      this.time > 0
    ) {
      this.tryPoacherReboundChain(
        attackingSide === 'home' ? this.homeTeam : this.awayTeam,
        attackingSide === 'home' ? this.awayTeam : this.homeTeam,
        this.currentLane,
        shooter,
      );
    }
  }

  private resolveFoul() {
    // 风格修正：`foulRate` 决定「这次犯规算在谁头上」，而不是改变全场
    // 犯规总数（总数由每分钟的独立 roll 和 key moment 的 0.3 入口决定）。
    // 默认两队都是 1.0 ⇒ 与原来的 50/50 完全等价。高压 / 凶狠打法拉高
    // 自己的系数，代价是同时吃到更多定位球判罚和更多牌。
    const homeFoulWeight =
      this.homeTeam.style.foulRate * this.homeTeam.morale.foulRate;
    const awayFoulWeight =
      this.awayTeam.style.foulRate * this.awayTeam.morale.foulRate;
    const foulingTeam =
      Math.random() < homeFoulWeight / (homeFoulWeight + awayFoulWeight)
        ? this.homeTeam
        : this.awayTeam;
    const victimTeam =
      foulingTeam === this.homeTeam ? this.awayTeam : this.homeTeam;
    const playerIdx = (Math.random() * foulingTeam.players.length) | 0;
    const player = foulingTeam.players[playerIdx];
    if (!player || player.isSentOff) return;

    const p = player.player as Player;
    const roll = Math.random();

    // v3 Track B: COMPOSED restraint — when a COMPOSED player would receive
    // a card or risk conceding a penalty/set-piece, they can keep cool and
    // pull out cleanly, emitting a visible restraint event instead of silently
    // swallowing the call.
    const spec = getActiveSpecialty(p);
    const foulingSide = this.sideOf(foulingTeam);
    if (
      spec?.code === 'COMPOSED' &&
      this.specialtyBudget.canEmitOverride(foulingSide)
    ) {
      const restraintProb = Math.min(
        0.75,
        OVERRIDE_DELTAS.COMPOSED_RESTRAINT_PROB *
          getTierTriggerWeight(spec.tier),
      );
      const isHighRisk = roll < 0.2 || this.currentLane === 'center';
      if (isHighRisk && Math.random() < restraintProb) {
        this.specialtyBudget.recordOverride(foulingSide);
        const rec = new SpecialtyAttributionRecorder();
        rec.record(p, 'foul_restraint', 'fouler', true, 1.0, {
          kind: 'override',
          scenarioCode: 'COMPOSED_RESTRAINT',
          decisive: true,
        });
        this.events.push({
          minute: this.time,
          clockSeconds: this.currentClockSeconds,
          type: 'foul',
          teamName: foulingTeam.name,
          playerId: p.id,
          lane: this.currentLane,
          data: {
            playerName: p.name,
            lane: this.currentLane,
            restraint: true,
          },
          specialtyContributions: rec.snapshot(),
        });
        return;
      }
    }

    // Bump the per-team foul counter. Counts every foul call regardless
    // of card outcome — the team-level stat fans compare. Plain fouls
    // no longer emit a `foul` event (see the else branch below), so this
    // is the only path that updates `MatchTeamStatsEntity.fouls`.
    if (foulingTeam === this.homeTeam) {
      this.matchStats.foulStats.home += 1;
    } else {
      this.matchStats.foulStats.away += 1;
    }
    this.halfStats.fouls += 1;

    // 红黄牌分布(参考真实足球,目标每场黄牌~2,红牌~0.15):
    //   - 直接红牌(暴力犯规/严重犯规):0.2% (原 10%, 真实 < 1%)
    //   - 黄牌(可累积两黄变红):18% (原 30%, 真实 8-12%)
    //   - 普通犯规(无牌,产生定位球):81.8% (原 60%)
    if (roll < 0.002) {
      // Direct Red Card - player leaves, no substitution (plays with 10 men)
      foulingTeam.sendOffPlayer(p.id);
      player.isSentOff = true;
      this.events.push({
        minute: this.time,
        clockSeconds: this.currentClockSeconds,
        type: 'red_card',
        teamName: foulingTeam.name,
        playerId: p.id,
      });
      this.halfStats.redCards += 1;
      foulingTeam.updateSnapshot(
        this.time,
        this.getTacticsForTeam(foulingTeam).pitchWidth,
      );
      // Emit a snapshot event so the FE timeline can land on the
      // post-red-card lineup (10 men) instead of a stale 5-min
      // snapshot taken before the dismissal.
      this.generateSnapshotEvent(this.time);
    } else if (roll < 0.2) {
      // Yellow Card - check for second yellow
      const currentYellows = player.yellowCards || 0;
      player.yellowCards = currentYellows + 1;

      if (currentYellows >= 1) {
        // Second yellow = red card - player leaves, no substitution (plays with 10 men)
        foulingTeam.sendOffPlayer(p.id);
        player.isSentOff = true;
        this.events.push({
          minute: this.time,
          clockSeconds: this.currentClockSeconds,
          type: 'red_card',
          teamName: foulingTeam.name,
          playerId: p.id,
        });
        this.halfStats.redCards += 1;
        foulingTeam.updateSnapshot(
          this.time,
          this.getTacticsForTeam(foulingTeam).pitchWidth,
        );
        // See direct-red-card branch above for rationale.
        this.generateSnapshotEvent(this.time);
      } else {
        // First yellow - also determine set piece
        this.events.push({
          minute: this.time,
          clockSeconds: this.currentClockSeconds,
          type: 'yellow_card',
          teamName: foulingTeam.name,
          playerId: p.id,
        });
        this.halfStats.yellowCards += 1;
        // Trigger set piece
        this.resolveSetPieceFromFoul(foulingTeam, victimTeam);
      }
    } else {
      // Plain foul — no card, no event emitted. The match-level foul
      // count is still tracked via `matchStats.foulStats` (see
      // `getMatchStats` and the processor's `calculateStats`), and
      // set pieces / injury checks below still run. We deliberately
      // don't push a 'foul' event here because:
      //   1. at ~12/min * 90min * 81.8% ≈ 8.8 events/team, they
      //      dominate the commentary feed with low-information rows;
      //   2. the foul *count* is what fans actually want to compare
      //      (cards are already their own event), and that's preserved
      //      on the team stats.
      this.resolveSetPieceFromFoul(foulingTeam, victimTeam);
    }

    // After resolving the foul, check if victim player gets injured
    this.checkAndGenerateInjury(victimTeam, 'collision');
  }

  /**
   * Determine and resolve set piece from foul.
   * Both central and wide lanes can produce direct or indirect free kicks,
   * with zone-appropriate probabilities:
   *   - center: 6% penalty, 9% direct FK (edge of box), 3% indirect FK (total 18%)
   *   - flank:  7.5% indirect FK (crossing delivery), 2.5% direct FK (total 10%)
   */
  private resolveSetPieceFromFoul(foulingTeam: Team, victimTeam: Team): void {
    const roll = Math.random();
    const isCenterLane = this.currentLane === 'center';

    if (isCenterLane) {
      if (roll < 0.06) {
        this.resolvePenalty(foulingTeam, victimTeam);
      } else if (roll < 0.15) {
        this.resolveDirectFreeKick(victimTeam, foulingTeam);
      } else if (roll < 0.18) {
        this.resolveIndirectFreeKick(victimTeam, foulingTeam);
      }
    } else {
      if (roll < 0.075) {
        this.resolveIndirectFreeKick(victimTeam, foulingTeam);
      } else if (roll < 0.1) {
        this.resolveDirectFreeKick(victimTeam, foulingTeam);
      }
    }
  }

  /**
   * Check if a player gets injured and generate injury event
   */
  private checkAndGenerateInjury(
    team: Team,
    actionType: 'tackle' | 'sprint' | 'jump' | 'collision' | 'other',
  ): void {
    // Pick the candidate pool in a single for-loop (no filter
    // allocation). We skip sent-off players (out of the game) AND
    // players already injured earlier in this match (P2-#10 —
    // without this, the same player could be picked twice and
    // stack two injury events in one match). If the entire team
    // is filtered out, the call is a no-op.
    let candidateIdx = -1;
    let candidateCount = 0;
    for (let i = 0; i < team.players.length; i++) {
      const p = team.players[i];
      if (p.isSentOff) continue;
      if (team.injuredThisMatch.has(p.player.id)) continue;
      // Reservoir-style random pick: each eligible player is
      // equally likely to end up as `candidateIdx` after the
      // loop, equivalent to `candidates[(Math.random() * candidates.length) | 0]`
      // but with zero array allocation.
      if (Math.random() * (candidateCount + 1) < 1) {
        candidateIdx = i;
      }
      candidateCount++;
    }
    if (candidateIdx === -1) return;

    const tacticalPlayer = team.players[candidateIdx];
    const player = tacticalPlayer.player as Player;
    if (!player) return;

    // Get player age (use a default if not available)
    const playerAge = (player as any).age || 25;

    // Get player stamina (use player currentStamina or default)
    const playerStamina = (player as any).currentStamina ?? 4.5;

    // Get player's current injury state (minor injury doubles injury probability)
    const playerInjuryState = (player as any).injuryState as
      | 'minor'
      | 'severe'
      | null;

    // Generate injury (v3: only PHYSICAL_BEAST retains global robustness)
    const injuryMult = getPhysicalBeastInjuryMultiplier(player);
    const injuryResult = InjurySystem.generateInjury(
      actionType,
      playerAge,
      playerStamina,
      team === this.homeTeam,
      team.doctorLevel,
      playerInjuryState,
      injuryMult,
      this.logger
        ? (result, ctx) => {
            this.logger?.debug(
              `[MatchEngine] injury triggered player=${player.id} (${player.name}) team=${team.name} type=${result.injuryType} severity=${result.severity} value=${result.injuryValue} days=${result.estimatedDays} actionType=${ctx.actionType} age=${ctx.playerAge.toFixed(2)} doctorLevel=${ctx.doctorLevel} fitnessCoachLevel=${ctx.fitnessCoachLevel}`,
            );
          }
        : undefined,
      team.fitnessCoachLevel,
    );

    if (
      injuryResult.willInjure &&
      injuryResult.injuryType &&
      injuryResult.severity &&
      injuryResult.injuryValue
    ) {
      // Mark this player as already injured so later
      // `checkAndGenerateInjury` calls in the same match skip them.
      team.injuredThisMatch.add(player.id);

      const injuryEventData: InjuryEventData = {
        playerId: player.id,
        injuryType: injuryResult.injuryType,
        severity: injuryResult.severity,
        injuryValue: injuryResult.injuryValue,
        estimatedRecoveryDays: injuryResult.estimatedDays ?? 1,
      };

      // Push injury event
      this.events.push({
        minute: this.time,
        clockSeconds: this.currentClockSeconds,
        type: 'injury',
        teamName: team.name,
        playerId: player.id,
        data: {
          injuryData: injuryEventData,
          injuryValue: injuryResult.injuryValue,
          estimatedRecoveryDays: injuryResult.estimatedDays ?? 1,
        },
      });
      // [RFC injury-time-2026] Bump the per-half stoppage counter.
      // Every injury that forces a treatment + (usually) a sub
      // adds ~1 min to the half's stoppage. `mild` injuries
      // that don't take the player off also count, since the
      // ref still pauses play briefly.
      this.halfStats.injuries += 1;

      // Player must leave the pitch: only `mild` lets the player
      // continue. `severe` (which absorbed the old `moderate` tier on
      // 2026-08-06) forces the player off. The engine tries a
      // same-position sub first; if none is available, the injured
      // player is sent off (10 men) — that is the realistic outcome
      // of, e.g., using all 3 subs earlier or the bench running dry.
      if (injuryResult.severity === 'severe') {
        const benchConfig =
          team === this.homeTeam ? this.homeBenchConfig : this.awayBenchConfig;
        const subPlayer = this.getSubstituteForPosition(
          benchConfig,
          tacticalPlayer.positionKey,
        );

        if (subPlayer) {
          // Get player names for the event
          const playerOutName = player.name;
          const playerInName = (subPlayer.player as Player).name;

          // Track stats for player going out
          const playerOutId = player.id;
          const playerInId = (subPlayer.player as Player).id;
          const outStats = this.playerMatchStats.get(playerOutId);
          if (outStats) {
            outStats.minutesPlayed = this.time;
          }

          // Perform substitution
          team.substitutePlayer(playerOutId, subPlayer);
          subPlayer.entryMinute = this.time;

          // Add substitution event
          this.events.push({
            minute: this.time,
            clockSeconds: this.currentClockSeconds,
            type: 'substitution',
            teamName: team.name,
            playerId: playerInId,
            data: {
              playerInName,
              playerOutName,
              playerInId,
              playerOutId,
              reason: 'injury',
              injuryData: injuryEventData,
            },
          });
          // Emit a snapshot event so the FE timeline can land on the
          // post-sub lineup (injured player out, sub in). Same
          // rationale as the explicit `substitution` branch in
          // `applyInstructionsForTeam`.
          this.generateSnapshotEvent(this.time);

          // Update match stats for player coming in
          const inStats = this.playerMatchStats.get(playerInId);
          if (inStats) {
            inStats.appearances++;
          } else {
            this.playerMatchStats.set(playerInId, {
              goals: 0,
              assists: 0,
              tackles: 0,
              shots: 0,
              saves: 0,
              appearances: 1,
              minutesPlayed: 0,
              contributionSum: 0,
              contributionCount: 0,
              starsSum: 0,
            });
            this.playerContributionHistory.set(playerInId, []);
          }
        } else {
          // No substitute available — player must leave the pitch anyway.
          // Treat as a forced send-off (team plays the rest with 10 men),
          // which mirrors real football when a club has used all subs or
          // has no fit option on that position.
          team.sendOffPlayer(player.id);
          this.events.push({
            minute: this.time,
            clockSeconds: this.currentClockSeconds,
            type: 'red_card',
            teamName: team.name,
            playerId: player.id,
            data: {
              playerName: player.name,
              reason: 'injury_no_sub',
              injuryData: injuryEventData,
            },
          });
          // See injury-with-sub branch below for rationale.
          this.generateSnapshotEvent(this.time);
        }
      }

      // Update team snapshot
      team.updateSnapshot(this.time, this.getTacticsForTeam(team).pitchWidth);
    }
  }

  private recordAttackSequence(sequence: {
    lane: Lane;
    midfieldLane?: Lane;
    attackingSide?: 'home' | 'away';
    attackType: AttackType;
    midfieldBattle: {
      homeStrength: number;
      awayStrength: number;
      winner: 'home' | 'away';
      /** Home-perspective expected win probability (0..1) from
       *  `duelProbability(homeControl, awayControl, ...)`. */
      probability: number;
    };
    attackPush: {
      attackPower: number;
      defensePower: number;
      success: boolean;
      attackingPlayer: TacticalPlayer | null;
      /** Defender credited with stopping the attack. Picked at the
       *  top of the push phase from `PUSH_DEFENDER_WEIGHT[lane]`
       *  (slot-weighted, mirror of the attacker's side) and reused
       *  for the `tackles` counter and surfaced on the event so
       *  turnover / blocked / save entries can name the player who
       *  made the play. `null` for the `interceptTriggered` (midfield
       *  steal → instant shot) and the `LONG_SHOT` paths — neither
       *  has a 1-v-1 marker. */
      defendingPlayer: TacticalPlayer | null;
      /** Attacker-perspective expected push success probability (0..1)
       *  from `duelProbability(attPower, defPower, ...)`. 0 when the
       *  sequence skipped the push phase (e.g. intercept-then-shoot). */
      probability: number;
      /** Composite offensive skill of the picked attacker
       *  (mean of dribbling×2, passing, pace). `null` if no
       *  candidate was found. */
      attackerComposite: number | null;
      /** Composite defensive skill of the picked defender
       *  (mean of defending×2, positioning, composure). `null`
       *  if no candidate was found. */
      defenderComposite: number | null;
      /** The `[-0.1, 0.1]` marginal folded into the team-level push
       *  probability. Positive ⇒ attacker was above his slot
       *  average (P nudged up). Negative ⇒ defender was above
       *  his slot average (P nudged down). 0 when the sequence
       *  skipped the push phase (intercept / LONG_SHOT) or when
       *  one side had no eligible candidate. */
      playerMarginal: number;
    };
    shot: {
      result: 'goal' | 'save' | 'blocked' | 'miss';
      shotType: ShotType;
      shooter: TacticalPlayer | null;
      assist: TacticalPlayer | null;
      shotQuality: number;
      gkRating: number;
    } | null;
    /** RFC 0003 — Specialty Attribution. Per-sequence
     *  recorder. The snapshot is taken just before the event is
     *  pushed to `this.events`; primary ownership is resolved
     *  here based on the final shot outcome (D8: "the person
     *  who triggered the outcome is primary"). */
    specialtyRecorder?: SpecialtyAttributionRecorder;
  }) {
    const {
      lane,
      midfieldLane = lane,
      attackType,
      midfieldBattle,
      attackPush,
      shot,
      specialtyRecorder,
    } = sequence;

    // Running lane counters for the FE snapshot panel.
    // `midfieldSide` is the side that won the midfield duel (`midfieldBattle.winner`);
    // `attackingSide` may flip when an interception triggers a counter-attack, so
    // attack-push counters credit `attackingSide` while midfield-battle counters
    // stay on `midfieldSide`.
    const midfieldSide = midfieldBattle.winner;
    const attackingSide = sequence.attackingSide ?? midfieldSide;
    const defendingSide: 'home' | 'away' =
      attackingSide === 'home' ? 'away' : 'home';
    const attackingTeam =
      attackingSide === 'home' ? this.homeTeam : this.awayTeam;
    const defendingTeamObj =
      defendingSide === 'home' ? this.homeTeam : this.awayTeam;

    const attackerCounters = this.laneCounters[attackingSide][lane];
    attackerCounters.attempts += 1;
    attackerCounters.pushProbabilitySum += attackPush.probability;
    if (attackPush.success) {
      attackerCounters.pushSuccess += 1;
    }
    const midfieldCounters = this.laneCounters[midfieldSide][midfieldLane];
    midfieldCounters.midfieldProbabilitySum += midfieldBattle.probability;
    midfieldCounters.midfieldBattles += 1;

    // Determine overall result
    let finalResult: 'goal' | 'save' | 'blocked' | 'miss' | 'defense_stopped';
    let eventType: MatchEvent['type'];

    if (shot) {
      finalResult = shot.result;
      eventType =
        shot.result === 'goal'
          ? 'goal'
          : shot.result === 'save'
            ? 'save'
            : 'miss';
    } else if (attackPush.success) {
      finalResult = 'blocked';
      eventType = 'miss';
    } else {
      finalResult = 'defense_stopped';
      eventType = 'turnover';
    }

    // Helper to get shot type name
    const getShotTypeName = (type: ShotType): string => {
      switch (type) {
        case ShotType.HEADER:
          return 'header';
        case ShotType.ONE_ON_ONE:
          return 'one-on-one';
        case ShotType.REBOUND:
          return 'rebound';
        case ShotType.LONG_SHOT:
          return 'long-range shot';
        default:
          return 'shot';
      }
    };

    const possessor = attackingTeam.name;
    const defender = defendingTeamObj.name;

    const scoreAfterEvent = {
      home:
        finalResult === 'goal' && attackingSide === 'home'
          ? this.homeScore + 1
          : this.homeScore,
      away:
        finalResult === 'goal' && attackingSide === 'away'
          ? this.awayScore + 1
          : this.awayScore,
    };

    // Build event data
    const eventData: any = {
      sequence: {
        attackType: AttackType[attackType],
        midfieldBattle: {
          homeTeam: this.homeTeam.name,
          awayTeam: this.awayTeam.name,
          homeStrength: Math.round((midfieldBattle.homeStrength) * 100) / 100,
          awayStrength: Math.round((midfieldBattle.awayStrength) * 100) / 100,
          winner:
            midfieldBattle.winner === 'home'
              ? this.homeTeam.name
              : this.awayTeam.name,
        },
        attackPush: {
          attackingTeam: possessor,
          attackingPlayer: attackPush.attackingPlayer
            ? (attackPush.attackingPlayer.player as Player).name
            : undefined,
          attackingPlayerId: attackPush.attackingPlayer
            ? (attackPush.attackingPlayer.player as Player).id
            : undefined,
          // Name of the defender credited with stopping the play (the
          // tackler on turnovers, the blocker on blocked shots, etc.).
          // Used by the FE `turnover` commentary template as `{tackler}`.
          defendingPlayer: attackPush.defendingPlayer
            ? (attackPush.defendingPlayer.player as Player).name
            : undefined,
          defendingPlayerId: attackPush.defendingPlayer
            ? (attackPush.defendingPlayer.player as Player).id
            : undefined,
          defendingTeam: defender,
          attackPower: Math.round((attackPush.attackPower) * 100) / 100,
          defensePower: Math.round((attackPush.defensePower) * 100) / 100,
          success: attackPush.success,
          // Push-duel skill profile — surfaces the player-vs-player
          // breakdown the engine applied. `null` for either composite
          // (or 0 for `playerMarginal`) means the push was skipped
          // (LONG_SHOT / intercept). FE can render "{tackler} dispossesses
          // {attacker} (marginal {playerMarginal})" with these.
          attackerComposite: attackPush.attackerComposite ?? null,
          defenderComposite: attackPush.defenderComposite ?? null,
          playerMarginal: attackPush.playerMarginal,
        },
        shot: shot
          ? {
              result: shot.result,
              shotType: ShotType[shot.shotType],
              shooter: shot.shooter
                ? (shot.shooter.player as Player).name
                : null,
              shooterId: shot.shooter
                ? (shot.shooter.player as Player).id
                : null,
              assist: shot.assist ? (shot.assist.player as Player).name : null,
              assistId: shot.assist ? (shot.assist.player as Player).id : null,
              shotQuality: shot.shotQuality,
              gkRating: Math.round((shot.gkRating) * 100) / 100,
            }
          : null,
      },
      lane: lane,
      result: !shot && finalResult === 'blocked' ? 'blocked' : undefined,
      scoreAfterEvent: finalResult === 'goal' ? scoreAfterEvent : undefined,
    };

    // Track player stats: goals and assists
    if (shot?.shooter) {
      const shooterId = (shot.shooter.player as Player).id;
      const shooterName = (shot.shooter.player as Player).name;
      const stats = this.playerMatchStats.get(shooterId);
      if (stats) {
        if (finalResult === 'goal') {
          stats.goals++;
          // Check for hat-trick (3 goals)
          if (stats.goals === 3) {
            this.pendingHatTricks.push({
              playerId: shooterId,
              playerName: shooterName,
              goals: stats.goals,
              minute: this.time,
            });
          }
          // An assist only counts if the shot went in. Crediting every
          // assisted attempt inflated season totals past the goal count
          // (426 assists against 130 goals in one division), and the column
          // is read as "goals they set up".
          if (shot.assist) {
            const assistId = (shot.assist.player as Player).id;
            const assistStats = this.playerMatchStats.get(assistId);
            if (assistStats) {
              assistStats.assists++;
            }
          }
        }
      }
    }

    // Track player shots + GK saves (per-player, not team-level).
    // shots counts every shot attempt by the shooter (goal,
    // miss, save by GK, block by defender); saves counts only
    // save outcomes and credits the defending team's GK.
    // Penalty shootout kicks (penalty_goal / penalty_miss at
    // minute=120) are NOT counted - they're a separate stat
    // from open-play shots and handleShot doesn't run for
    // them (they go through  resolvePenaltyShootout instead).
    if (shot) {
      // Shooter side: every shot attempt counts as 1 shot.
      // The engine's  finalResult for a shot outcome is one
      // of {goal, miss, save, blocked} - all four are shot
      // attempts. defense_stopped is a non-shot turnover
      // and is intentionally excluded.
      if (shot.shooter) {
        const shooterStats = this.playerMatchStats.get(
          (shot.shooter.player as Player).id,
        );
        if (shooterStats) shooterStats.shots++;
      }
      // GK side: only save outcomes credit the defending
      // team's GK. defendingTeam.getGoalkeeper() resolves
      // to whoever is between the posts this minute (which
      // can change if the starter was sent off and a
      // outfield player had to fill in).
      if (finalResult === 'save') {
        const gk = defendingTeamObj.getGoalkeeper();
        if (gk) {
          const gkStats = this.playerMatchStats.get(
            (gk.player as Player).id,
          );
          if (gkStats) gkStats.saves++;
        }
      }
    }

    // Track tackles: defense_stopped means defensive player made a tackle.
    // We re-use the defender already picked in `simulateKeyMoment`
    // (`attackPush.defendingPlayer`) so the tackle counter and the
    // event's named tackler line up.
    if (finalResult === 'defense_stopped' && attackPush.defendingPlayer) {
      this.teamCounters[defendingSide].tackles++;
      const defenderId = (attackPush.defendingPlayer.player as Player).id;
      const stats = this.playerMatchStats.get(defenderId);
      if (stats) {
        stats.tackles++;
      }
    }

    // Create the event
    const eventPlayer =
      shot?.shooter ??
      (eventType === 'turnover' || eventType === 'miss'
        ? attackPush.attackingPlayer
        : null);

    // C 方案：一次「推进被拦下」的进攻没有任何后续后果 —— 牌只来自
    // resolveFoul，角球只来自 blocked / save，所以它在解说里是纯噪音。
    // 用丢弃数组而不是跳过整段 push，避免重排下面 40 行事件体。
    const stoppedAttackSink: typeof this.events = [];
    (finalResult === 'defense_stopped' ? stoppedAttackSink : this.events).push({
      minute: this.time,
      clockSeconds: this.currentClockSeconds,
      type: eventType,
      teamName: possessor,
      playerId: eventPlayer ? (eventPlayer.player as Player).id : undefined,
      // `relatedPlayerId` carries the assist for shot outcomes, OR the
      // tackler for turnover. The two share one slot because the FE
      // comment template only ever reads one of them at a time (it
      // branches on `eventType` first).
      relatedPlayerId: shot?.assist
        ? (shot.assist.player as Player).id
        : eventType === 'turnover' && attackPush.defendingPlayer
          ? (attackPush.defendingPlayer.player as Player).id
          : undefined,
      data: eventData,
      // RFC 0003 — Specialty Attribution. The recorder returns
      // `undefined` when no hook fired; we forward that as
      // `undefined` so the field is omitted from the wire
      // payload entirely (cleaner than `specialtyContributions:
      // []` and aligns with the partial-index `WHERE NOT NULL`
      // contract). The snapshot is post-processed below to
      // resolve `isPrimary` based on the outcome.
      ...this.resolveSpecialtyAttribution(specialtyRecorder, eventType, shot),
    });

    if (eventType === 'goal') {
      // Emit a snapshot event right after the goal so the FE timeline
      // can land on the post-goal lineup / state instead of a stale
      // 5-min snapshot taken before the goal was scored. Without
      // this, clicking the goal marker snaps to the prior 5-min
      // snapshot and the score / lineup read as if nothing
      // happened.
      this.generateSnapshotEvent(this.time);
      this.logger?.debug(
        `[MatchEngine] goal minute=${this.time} scorer=${
          shot?.shooter ? (shot.shooter.player as Player).name : 'unknown'
        } assist=${
          shot?.assist ? (shot.assist.player as Player).name : 'none'
        } score=${scoreAfterEvent.home}-${scoreAfterEvent.away}`,
      );
    }

    // Trigger corner when ball goes out behind the goal line off a defender / keeper.
    // Both blocked shots and saves can produce a corner:
    //   - blocked (后卫/防守球员挡出): 高概率 → 角球 (87%)
    //   - save    (门将扑出):       中概率 → 角球 (28%)
    // 综合目标 ~1.5 角球/场: block 0.45 × 0.87 + save 4.0 × 0.28 ≈ 1.51
    // 用户 2026-08-05 决定,之前只看 blocked 太少所以加 save。
    if (shot?.shooter) {
      let cornerChance = 0;
      if (finalResult === 'blocked') cornerChance = 0.42;
      else if (finalResult === 'save') cornerChance = 0.13;
      if (cornerChance > 0 && attackType === AttackType.CROSS) {
        const attWidth = this.getTacticsForTeam(attackingTeam).pitchWidth;
        cornerChance = Math.min(
          0.85,
          cornerChance * 1.65 * (attWidth === PitchWidth.WIDE ? 1.15 : 1.0),
        );
      }
      if (cornerChance > 0 && Math.random() < cornerChance) {
        this.resolveCorner(attackingTeam, defendingTeamObj);
      }
    }

    // 更新统计数据
    this.updateStats(attackType, shot, finalResult, midfieldSide);
  }

  /**
   * 更新比赛统计
   */
  private updateStats(
    attackType: AttackType,
    shot: any,
    result: string,
    midfieldWinner: 'home' | 'away',
  ) {
    const attackKey = AttackType[attackType];
    this.matchStats.attackTypeStats[attackKey].attempts++;

    if (shot) {
      const shotKey = ShotType[shot.shotType];
      this.matchStats.attackTypeStats[attackKey].shots++;
      this.matchStats.shotTypeStats[shotKey].attempts++;

      if (result === 'goal') {
        this.matchStats.attackTypeStats[attackKey].goals++;
        this.matchStats.shotTypeStats[shotKey].goals++;
      } else if (result === 'save') {
        this.matchStats.shotTypeStats[shotKey].saves++;
      } else if (result === 'miss') {
        this.matchStats.shotTypeStats[shotKey].misses++;
      } else if (result === 'blocked') {
        this.matchStats.shotTypeStats[shotKey].blocks++;
      }
    }

    // 更新控球统计:按 mid 胜方算,跟 push 结果无关
    // 真实足球控球率反映的是"持球时间"占比,本质上 = mid 胜率(push 失败的
    // turnover 球权归 mid 败方,跟"mid 胜方持球"是同一件事)。
    // 之前按 push 结果算会被 push 50% 拉向 50/50,跟真实偏离。
    if (midfieldWinner === 'home') {
      this.matchStats.possessionStats.home++;
    } else {
      this.matchStats.possessionStats.away++;
    }
  }

  private selectShooter(
    team: Team,
    options: {
      phase?: 'counter' | 'normal';
      shotType?: ShotType;
      attackType?: AttackType;
    } = {},
  ): TacticalPlayer {
    // Single-pass position bucketing. The legacy code did four
    // `Array.filter` passes (candidates / cfs / ws / ams) which
    // allocated four arrays per call. With ~25-30 `selectShooter`
    // calls per match, that's ~100-120 throwaway arrays / match
    // churning the young-generation GC. This single loop writes
    // straight into the four target buckets.
    const cfs: TacticalPlayer[] = [];
    const ws: TacticalPlayer[] = [];
    const ams: TacticalPlayer[] = [];
    const all: TacticalPlayer[] = [];
    for (const p of team.players) {
      if (p.isSentOff) continue;
      if (p.positionKey.includes('GK')) continue;
      all.push(p);
      const k = p.positionKey;
      if (isForwardSlot(k)) cfs.push(p);
      else if (isWideAttackerSlot(k)) ws.push(p);
      else if (isAttackingMidSlot(k)) ams.push(p);
    }
    const len = all.length;
    if (len === 0) {
      // Defensive fallback — only reached if every outfield player was sent off.
      const fallback = team.players.find((p) => !p.isSentOff);
      return fallback ?? team.players[0];
    }

    // v2.7: selectShooter no longer reads `player.coreSpecialty` to
    // weight the pick. Picker is uniform-within-bucket: the
    // position-bucket distribution (CF 40% / W 20% / AM 15% /
    // other 25%) is preserved, but **within** a bucket every
    // eligible player is equally likely to be picked.
    //
    // Specialty effects on shot selection are now purely
    // *passive*: the picked shooter's `shotHeaderMultiplier`
    // (AERIAL_THREAT) / `shotNormalMultiplier` (PHYSICAL_BEAST)
    // / `shotPenaltyMultiplier` (COMPOSED) etc. apply to the
    // shoot rating if (and only if) the picked player happens
    // to carry the specialty. The engine does not steer the
    // pick toward specialty holders. A POACHER FW still gets
    // picked more often than a non-POACHER FW because POACHER
    // players tend to have higher positioning / finishing
    // attributes — that natural attribute edge is what the
    // user wants to preserve (per "一视同仁 — engine shouldn't
    // *deliberately* find specialty holders" 2026-08-25).
    const phase = options.phase ?? 'normal';
    const shotType = options.shotType;
    // v2.5 attackType option kept for downstream use (none right
    // now) but no longer reads it to weight the pick.
    const attackType = options.attackType;
    void attackType; // explicitly unused since v2.7
    const pickInBucket = (bucket: TacticalPlayer[]): TacticalPlayer => {
      // v2.7: uniform-within-bucket pick. Every eligible (non-
      // sent-off) player has equal probability regardless of
      // `coreSpecialty`. Replaces the v2.0-v2.6 weighted-pick
      // (which read 4 specialty keys to bias the pick).
      return bucket[(Math.random() * bucket.length) | 0];
    };

    // 射手权重：CF 40% | W 20% | AM 15% | 其他 25%
    const rand = Math.random();

    // 优先 CF（40%）
    if (cfs.length > 0 && rand < 0.4) {
      return pickInBucket(cfs);
    }

    // 其次 W（20%）
    if (ws.length > 0 && rand < 0.6) {
      // 0.40 + 0.20
      return pickInBucket(ws);
    }

    // 再次 AM（15%）
    if (ams.length > 0 && rand < 0.75) {
      // 0.60 + 0.15
      return pickInBucket(ams);
    }

    // 其他位置随机（剩余 25%）— pick from the full bucket so a
    // CFs/Ws/AMs player can still be picked in this branch.
    return pickInBucket(all);
  }

  /**
   * 远射射手选择：按位置权重，不看属性
   * AM(45%) > W(25%) > CM(20%) > 其他(10%)
   */
  private selectLongShotShooter(team: Team): TacticalPlayer {
    // Single-pass bucketing (was 4 filter allocations). `outfield`
    // mirrors the legacy "no sent off, no GK" candidates pool;
    // `ams` / `ws` / `cms` are the position-bucket picks; `others`
    // is what falls through.
    const outfield: TacticalPlayer[] = [];
    const ams: TacticalPlayer[] = [];
    const ws: TacticalPlayer[] = [];
    const cms: TacticalPlayer[] = [];
    const others: TacticalPlayer[] = [];
    for (const p of team.players) {
      if (p.isSentOff) continue;
      if (p.positionKey.includes('GK')) continue;
      outfield.push(p);
      const k = p.positionKey;
      if (isAttackingMidSlot(k)) ams.push(p);
      else if (isWideAttackerSlot(k)) ws.push(p);
      else if (isCentralMidSlot(k)) cms.push(p);
      else others.push(p);
    }
    if (outfield.length === 0) {
      // Should never happen — team has at least 11 players and
      // only 1 is GK. Fall through to a uniform-random pick on
      // whatever non-sent-off players are left.
      const fallback: TacticalPlayer[] = [];
      for (const p of team.players) {
        if (!p.isSentOff) fallback.push(p);
      }
      if (fallback.length === 0) return team.players[0];
      return fallback[(Math.random() * fallback.length) | 0];
    }

    // 优先级1：AM（45%）
    if (ams.length > 0 && Math.random() < 0.45) {
      return ams[(Math.random() * ams.length) | 0];
    }

    // 优先级2：W（25%，在剩余55%中）
    if (ws.length > 0 && Math.random() < 0.4545) {
      // 0.25 / 0.55
      return ws[(Math.random() * ws.length) | 0];
    }

    // 优先级3：CM（20%，在剩余30%中）
    if (cms.length > 0 && Math.random() < 0.6667) {
      // 0.20 / 0.30
      return cms[(Math.random() * cms.length) | 0];
    }

    // 优先级4：其他位置（剩余10%）
    if (others.length > 0) {
      return others[(Math.random() * others.length) | 0];
    }

    return outfield[(Math.random() * outfield.length) | 0];
  }

  private selectAssist(
    team: Team,
    shooter: TacticalPlayer,
    attackType: 'CROSS' | 'OTHER' = 'OTHER',
  ): TacticalPlayer | null {
    // Single-pass bucketing (was 3 filter allocations: candidates /
    // widePlayers / preferredAssisters). Build all three buckets in
    // one loop. `widePlayers` and `preferredAssisters` are
    // *disjoint* (the wide predicates use LB/RB/WBL/WBR/LW/RW; the
    // preferred predicates use AM/CM/W), so the bucket predicates
    // below are mutually exclusive at the position-key level and
    // cover the same set as the legacy filters.
    const candidates: TacticalPlayer[] = [];
    const widePlayers: TacticalPlayer[] = [];
    const preferredAssisters: TacticalPlayer[] = [];
    for (const p of team.players) {
      if (p.isSentOff) continue;
      if (p === shooter) continue;
      if (p.positionKey.includes('GK')) continue;
      candidates.push(p);
      const k = p.positionKey;
      if (isWideCrossAssisterSlot(k)) {
        widePlayers.push(p);
      }
      if (isPreferredAssisterSlot(k)) {
        preferredAssisters.push(p);
      }
    }

    if (candidates.length === 0) return null;

    // Per-bucket weighted pick. v2 PLAYMAKER (1.0 / 1.175 / 1.25 /
    // 1.35 for no-spec / B / S / G) and v2 CROSSER (1.0 / 1.14 / 1.20
    // / 1.28) bias the assister pick inside whichever bucket we
    // landed in. Specialty holders become likelier without changing
    // the bucket-level position distribution. Falls back to uniform
    // random when the bucket has no specialty holder (the common case
    // for ~50% of teams).
    // v2.7: uniform-within-bucket pick — no specialty weighting.
    // Replaces the v2.0-v2.6 weighted pick which read
    // `selectAssistWeight` to bias the pick toward PLAYMAKER /
    // CROSSER holders. Now the assister is any eligible player
    // in the bucket (CROSS → wide players; OTHER → preferred
    // midfielders/wingers; final fallback → full candidates).
    const pickFromBucket = (bucket: TacticalPlayer[]): TacticalPlayer =>
      bucket[(Math.random() * bucket.length) | 0];

    // For CROSS (传中), the assister must be a wide player
    if (attackType === 'CROSS') {
      if (widePlayers.length > 0) {
        return pickFromBucket(widePlayers);
      }
      // Fallback: no wide player available, no assist
      return null;
    }

    // For other attack types, prioritize midfielders and wingers
    if (preferredAssisters.length > 0 && Math.random() < 0.7) {
      return pickFromBucket(preferredAssisters);
    }

    return pickFromBucket(candidates);
  }

  /**
   * 根据当前路（lane）选择进攻类型（受天气 + 球队打法影响）
   * @param lane 当前攻击的路
   * @returns 进攻类型枚举
   */
  private selectAttackType(lane: Lane): AttackType {
    const distribution = LANE_ATTACK_DISTRIBUTION[lane];
    if (!distribution) {
      return AttackType.SHORT_PASS;
    }

    // Get weather weights
    const weatherWeights =
      WEATHER_ATTACK_WEIGHTS[this.weather] || WEATHER_ATTACK_WEIGHTS['cloudy'];

    // Fold every pass (lane distribution × weather × style → sum →
    // normalize → cumulative draw) into one. Legacy allocated
    // two intermediate 5-element arrays and walked the
    // distribution 3 times (`.map` + `.reduce` + final draw
    // loop). Distribution is always 5 elements (AttackType enum),
    // so unrolling is both readable and allocation-free.
    // 打法风格：进攻方式倾向（5 元素倍率，null = 不改）。
    // 这是「长传冲吊 vs 控球」落地的地方 —— 它改的是打法组合而不是强度：
    // CROSS/LONG_SHOT 加权会把球往边路和远射带，SHORT_PASS/THROUGH_PASS
    // 加权则把球留在脚下。见 engine/style.ts。
    // （tempo 曾在这里再乘一层 `TEMPO_MODIFIERS[].attackTypeWeights`，
    // BALANCED 全为 1.0，删除后行为等价。）
    const styleWeights = this.possessionTeam.style.attackTypeWeights;

    const w0 =
      distribution[0] * weatherWeights[0] * (styleWeights?.[0] ?? 1);
    const w1 =
      distribution[1] * weatherWeights[1] * (styleWeights?.[1] ?? 1);
    const w2 =
      distribution[2] * weatherWeights[2] * (styleWeights?.[2] ?? 1);
    // v2.7: DRIBBLER no longer biases the attack type toward
    // DRIBBLE. `selectAttackType` now reads only the lane
    // distribution × weather × team style; the `select_attack_type`
    // event is unused and the corresponding `teamSampledEventMultiplier`
    // call is removed. The team can still end up running a DRIBBLE
    // attack type by chance (the bucket weight is preserved); the
    // specialty is no longer *looking for* DRIBBLER holders to
    // make that happen. The DRIBBLER specialty's per-passer pushDuel
    // buff (1.15 on DRIBBLE) is unaffected — that's a passive
    // multiplier on a player who *happens* to be in the run, not
    // a steering of the pick itself.
    const w3 =
      distribution[3] * weatherWeights[3] * (styleWeights?.[3] ?? 1);
    const w4 =
      distribution[4] * weatherWeights[4] * (styleWeights?.[4] ?? 1);

    const sum = w0 + w1 + w2 + w3 + w4;
    // 归一化（保持总和为100）— equivalent to the legacy
    // `(w / sum) * 100`. Pre-multiply the 100/sum into each weight
    // so the draw loop just walks the cumulative sum.
    const scale = 100 / sum;
    const rand = Math.random() * 100;
    let cumulative = w0 * scale;
    if (rand < cumulative) return AttackType.CROSS;
    cumulative += w1 * scale;
    if (rand < cumulative) return AttackType.SHORT_PASS;
    cumulative += w2 * scale;
    if (rand < cumulative) return AttackType.THROUGH_PASS;
    cumulative += w3 * scale;
    if (rand < cumulative) return AttackType.DRIBBLE;
    cumulative += w4 * scale;
    if (rand < cumulative) return AttackType.LONG_SHOT;

    return AttackType.SHORT_PASS; // Fallback (numeric drift)
  }

  /**
   * 根据进攻类型选择射门类型
   * @param attackType 进攻类型
   * @returns 射门类型
   */
  private selectShotType(
    attackType: AttackType,
    defendingWidth: PitchWidth = PitchWidth.BALANCED,
  ): ShotType {
    const rand = Math.random() * 100;

    switch (attackType) {
      case AttackType.CROSS: {
        // 传中：头球 50%，抽射 30%，补射 20%
        // v2.7: CROSSER no longer biases HEADER chance on CROSS.
        // The shot-type distribution is fixed (50/30/20) and only
        // a *passive* `shotHeaderMultiplier` on the picked shooter
        // applies (e.g. if the picked player happens to be
        // AERIAL_THREAT, the header shoot rating is × 1.10). The
        // engine no longer steers toward HEADER shots when a
        // CROSSER is on the pitch.
        const headerP = 50;
        const normalP = 80;
        if (rand < headerP) return ShotType.HEADER;
        if (rand < normalP) return ShotType.NORMAL;
        return ShotType.REBOUND;
      }

      case AttackType.SHORT_PASS:
        // 短传配合：抽射 80%，补射 20%
        return rand < 80 ? ShotType.NORMAL : ShotType.REBOUND;

      case AttackType.THROUGH_PASS: {
        // 直塞：常规单刀 50% / 抽射 50%；对手防线收窄压缩肋部空间时单刀降至 38%
        const oneOnOneP = defendingWidth === PitchWidth.NARROW ? 38 : 50;
        return rand < oneOnOneP ? ShotType.ONE_ON_ONE : ShotType.NORMAL;
      }

      case AttackType.DRIBBLE:
        // 突破：抽射 70%，补射 30%
        return rand < 70 ? ShotType.NORMAL : ShotType.REBOUND;

      case AttackType.LONG_SHOT:
        return ShotType.LONG_SHOT;

      default:
        return ShotType.NORMAL;
    }
  }

  /**
   * 计算头球评分
   * 头球靠位置争顶和空中能力：finishing×5 + composure×3 + positioning×2
   * header_specialist: 头球射门评分 +8%
   *
   * RFC 0003 — `recorder` is optional. When passed, the
   * AERIAL_THREAT hook fire is captured for FE surfacing.
   */
  private calculateHeaderRating(
    player: Player,
    _recorder?: SpecialtyAttributionRecorder,
  ): number {
    const attrs = player.attributes;
    return (
      (attrs.finishing ?? 10) * 4 +
      (attrs.strength ?? 10) * 2.5 +
      (attrs.positioning ?? 10) * 2 +
      (attrs.composure ?? 10) * 1.5
    );
  }

  private calculateShootRating(
    player: Player,
    _recorder?: SpecialtyAttributionRecorder,
  ): number {
    const attrs = player.attributes;
    return (attrs.finishing ?? 10) * 7 + (attrs.composure ?? 10) * 3;
  }

  private calculateReboundRating(
    player: Player,
    _recorder?: SpecialtyAttributionRecorder,
  ): number {
    const attrs = player.attributes;
    return (
      (attrs.finishing ?? 10) * 5 +
      (attrs.positioning ?? 10) * 3 +
      (attrs.composure ?? 10) * 2
    );
  }

  private calculateOneOnOneRating(
    player: Player,
    _recorder?: SpecialtyAttributionRecorder,
  ): number {
    const attrs = player.attributes;
    return (
      (attrs.finishing ?? 10) * 7 +
      (attrs.composure ?? 10) * 2 +
      (attrs.dribbling ?? 10) * 1
    );
  }

  private calculateLongShotRating(
    player: Player,
    _recorder?: SpecialtyAttributionRecorder,
  ): number {
    const attrs = player.attributes;
    const baseRating =
      (attrs.finishing ?? 10) * 7 + (attrs.composure ?? 10) * 3;
    const minDistance = 18;
    const maxDistance = 30;
    const distance = minDistance + Math.random() * (maxDistance - minDistance);
    const distanceFactor = 1 - (distance - minDistance) / 50;
    return baseRating * distanceFactor;
  }

  private resolveDuel(
    valA: number,
    valB: number,
    k: number,
    offset: number,
  ): boolean {
    // 阶段 2 兼容层：保留旧 (k, offset) 四参签名，内部委托给 duel.ts。
    //
    // 旧公式语义：
    //   ratio = valA / valB
    //   P = sigmoid(-(ratio - 1 - offset/100) * k)
    //
    // 当 valA == valB（ratio=1）时，旧公式 P = sigmoid(offset * k / 100)
    // 即负 offset → sigmoid 负数 → 低 P；正 offset → sigmoid 正数 → 高 P
    // 注意：offset 的方向是"让 A 更难赢"为正（对应公式里的 -(ratio-1) 平移）
    //
    // 把这个值作为新公式的 baseline，让"对等点 P"与旧行为一致：
    //   baseline = sigmoid(offset * k / 100)
    //
    // 注：旧公式在 ratio 上线性（ratio - 1），新公式在 log(ratio) 上线性。
    // 对等点附近两种曲线接近相同，但 ratio > 2 时会有微小差异。
    // 后续阶段会按场景引入 amplification > 1.0 以匹配业务直觉。
    const baseline = 1 / (1 + Math.exp((offset * k) / 100));
    return resolveDuelPure(valA, valB, {
      baseline,
      sensitivity: Math.max(0.5, k * 0.5),
      convexity: 0,
    });
  }

  private changeLane() {
    // Lane is determined neutrally — opportunities appear regardless of which team will get possession.
    // Base distribution: left=29, center=42, right=29. Hard-coded
    // values (sum = 100) so the normalization and cumulative draw
    // are constant-time arithmetic with no array allocation. Called
    // once per `simulateKeyMoment` (~20×/match).
    const rand = Math.random() * 100;
    if (rand < 29) {
      this.currentLane = 'left';
    } else if (rand < 71) {
      // 29 + 42 = 71
      this.currentLane = 'center';
    } else {
      this.currentLane = 'right';
    }
  }

  private generateSnapshotEvent(time: number, clockSecondsOverride?: number) {
    // Use the override (boundary events: initial kickoff, ET 1H kickoff)
    // when present; otherwise rely on `this.currentClockSeconds` which
    // `simulateMinute` cached at the top of every tick. The in-loop
    // snapshot helper calls in `recordAttackSequence` / `resolveFoul` /
    // `checkAndGenerateInjury` all run under `simulateMinute` so they
    // see the right value without an explicit argument.
    const clockSeconds = clockSecondsOverride ?? this.currentClockSeconds;
    const homeSnapshot = this.homeTeam.getSnapshot();
    const awaySnapshot = this.awayTeam.getSnapshot();

    // Record lane strength history for averaging
    if (homeSnapshot) {
      this.laneStrengthHistory.home.push({
        minute: time,
        laneStrengths: homeSnapshot.laneStrengths,
      });
    }
    if (awaySnapshot) {
      this.laneStrengthHistory.away.push({
        minute: time,
        laneStrengths: awaySnapshot.laneStrengths,
      });
    }

    const mapPlayerStates = (team: Team, isFullMatchSnapshot: boolean) => {
      const teamStates = [];
      for (let i = 0; i < team.players.length; i++) {
        const tacticalPlayer = team.players[i];
        if (tacticalPlayer.isSentOff) continue;

        const player = tacticalPlayer.player as Player;
        const fitness = team.playerFitness[i];
        // Compute multiplier + fitnessFactor together — the legacy
        // pair of `getFitnessFactor` + `calculateMultiplier` re-ran
        // the same `consumed / buffer / exp(-F_LAMBDA *
        // overdraftRatio)` branch twice per player per snapshot
        // (~22 × 18 = ~400 calls / match). The combined method folds
        // the fitness factor into the multiplier in a single pass.
        const { multiplier, fitnessFactor } =
          ConditionSystem.getMultiplierWithFitnessFactor(
            fitness,
            player.currentStamina,
            player.form,
            player.experience,
          );

        // Calculate stars based on position
        let stars = 0.5;
        let normalizedContribution = 0; // For history tracking (0-100 scale)
        if (tacticalPlayer.positionKey === 'GK') {
          // GK: apply multiplier first, then normalize to 0-100 scale
          // gkRating range: ~100 (skill 10) to ~200 (skill 20).
          // Divided by 2.15 so a top keeper at a neutral multiplier
          // (200 × 1.0 ÷ 2.15 ÷ 2.2) lands at ~42 rungs ≈ 21, i.e.
          // 20 stays reachable but exceptional. No upper clamp: a
          // freak keeper is allowed past 20.
          const gkRating =
            AttributeCalculator.calculateAndCacheGKSaveRating(player);
          const rawContribution = gkRating * multiplier;
          normalizedContribution = rawContribution / 2.0;
          stars = contributionToStars(normalizedContribution);
        } else {
          // Outfield: apply multiplier then normalize to 0-100 scale
          const positionFit = this.getPositionFit(
            player,
            tacticalPlayer.positionKey,
          );
          const rawContribution = positionFit * multiplier;
          // No /1.2 normalisation. Dividing by the theoretical maximum
          // multiplier assumed "max skills AND best condition at once",
          // which almost never happens (potential caps growth), so every
          // real player was pushed down a couple of grades. The raw
          // contribution already is the 0-100 scale.
          normalizedContribution = rawContribution;
          stars = contributionToStars(normalizedContribution);
        }

        // Position fit and the GK save rating are on different scales;
        // each branch carries its own divisor (2.05 for keepers, none for
        // outfield, where the fit already is a 0-100 number).

        // Track contribution and stars history for this player
        // Use normalizedContribution for consistent 0-100 scale across all positions
        const playerHistory = this.playerContributionHistory.get(player.id);
        if (playerHistory) {
          playerHistory.push({
            minute: time,
            contribution: normalizedContribution,
            stars,
          });
        }

        // A player needs full bio data if it's the global full snapshot (min 0) or if they just appeared (sub)
        const prevState = this.lastSnapshotPlayerState.get(player.id);
        const isNewPlayer = !prevState || !this.knownPlayerIds.has(player.id);
        const needsFullData = isFullMatchSnapshot || isNewPlayer;

        const entryMinute = tacticalPlayer.entryMinute || 0;
        const currRepeatable: Record<string, unknown> = {
          // Emit the canonical slot key the editor stored (`CBL`,
          // `CMR`, ...) so the FE renders 3 distinct markers for a
          // 3-CB team. Falls back to the family-folded `positionKey`
          // for sub entrants who just swapped on (no `lineupSlotKey`
          // of their own — the swap path keeps the out-player's
          // `positionKey` on the in-player until the next snapshot).
          p: tacticalPlayer.lineupSlotKey ?? tacticalPlayer.positionKey,
          st: Math.round(fitness * 10) / 10,
          f: player.form,
          ff: Math.round(fitnessFactor * 1000) / 1000,
          pc: Math.round(normalizedContribution * 10) / 10, // Normalized to 0-100 scale
          // Power rating 0–20 in 2-point steps (0.5-step × 4 = the
          // 5-star max → 20 mapping). Emitted directly on the
          // 0–20 scale so the FE just reads and displays.
          sr: stars,
          ...(entryMinute > 0 ? { em: entryMinute } : {}),
        };

        const state: any = { id: player.id };
        if (!prevState) {
          Object.assign(state, currRepeatable);
          this.lastSnapshotPlayerState.set(player.id, { ...currRepeatable });
        } else {
          for (const k of ['p', 'st', 'f', 'ff', 'pc', 'sr', 'em'] as const) {
            if (currRepeatable[k] === undefined) continue;
            if (prevState[k] !== currRepeatable[k]) {
              state[k] = currRepeatable[k];
              prevState[k] = currRepeatable[k];
            }
          }
        }

        if (needsFullData) {
          state.n = player.name;
          state.o = player.overall || 50;
          state.ex = Math.round((player.experience || 0) * 100) / 100;
          state.age = player.exactAge[0] || 0;
          state.ad = player.exactAge[1] || 0;
          // state.ap (appearance) removed: the underlying `player.appearance` field
          // was dropped in commit 952c812. Keep this comment as a marker in case a
          // replacement visual attribute is introduced later.

          // Mark as known so we don't send full data again
          this.knownPlayerIds.add(player.id);
        }
        teamStates.push(state);
      }
      return teamStates;
    };

    const formatLanes = (ls: any) => {
      if (!ls) return null;
      const res: any = {};
      for (const [lane, phases] of Object.entries(ls)) {
        // The internal `Team.updateSnapshot()` accumulator produces
        // values in a 0–1000 magnitude (each player's
        // `att*multiplier*attackLaneMultiplier` summed across 11
        // starters). The FE previously divided by 100 at two
        // display sites to make the numbers UI-readable (880 → 8.8).
        // Folding that `/100` into the engine means the SNAPSHOT
        // payload already carries the display magnitude, so the FE
        // becomes a thin renderer. Divide-then-round is correct: a
        // raw 880.55 → 8.8055 → "8.8" (1-decimal as before).
        const snapLane = (raw: number | undefined): number => {
          const v = raw || 0;
          if (!Number.isFinite(v) || v <= 0) return 0;
          return Math.round(Math.floor((v + 1e-6) / 24) * 2) / 10;
        };
        res[lane] = {
          atk: snapLane((phases as any).attack),
          def: snapLane((phases as any).defense),
          pos: snapLane((phases as any).possession),
        };
      }
      return res;
    };

    // Lane counters as they stand at this snapshot — running totals since
    // engine start. Two rates live here:
    //   - `pr`  = pushProbabilitySum / attempts   (engine-computed
    //             expected push success probability; 0 when no pushes yet)
    //   - `mpr` = midfieldProbabilitySum / midfieldBattles  (engine-computed
    //             expected possession win probability; 0 when no battles yet)
    // The FE's Push Success Rate and Possession Share panels read these
    // directly — no client-side division, no "1/1 = 100%" small-sample
    // noise. `att` is kept for debugging / future use.
    const formatCounters = (
      counters: Record<
        Lane,
        {
          attempts: number;
          pushSuccess: number;
          pushProbabilitySum: number;
          midfieldProbabilitySum: number;
          midfieldBattles: number;
        }
      >,
    ) => {
      const out: any = {};
      for (const lane of ['left', 'center', 'right'] as const) {
        const cell = counters[lane];
        const prRaw =
          cell.attempts > 0 ? cell.pushProbabilitySum / cell.attempts : 0;
        const mprRaw =
          cell.midfieldBattles > 0
            ? cell.midfieldProbabilitySum / cell.midfieldBattles
            : 0;
        out[lane] = {
          att: cell.attempts,
          ps_: cell.pushSuccess,
          pr: Math.round(prRaw * 1000) / 1000,
          mpr: Math.round(mprRaw * 1000) / 1000,
        };
      }
      return out;
    };

    this.events.push({
      minute: time,
      clockSeconds,
      type: 'snapshot',
      data: {
        h: {
          n: time === 0 ? this.homeTeam.name : undefined,
          ls: formatLanes(homeSnapshot?.laneStrengths),
          lc: formatCounters(this.laneCounters.home),
          gk: Math.round(((homeSnapshot?.gkRating || 0)) * 10) / 10,
          ps: mapPlayerStates(this.homeTeam, time === 0),
        },
        a: {
          n: time === 0 ? this.awayTeam.name : undefined,
          ls: formatLanes(awaySnapshot?.laneStrengths),
          lc: formatCounters(this.laneCounters.away),
          gk: Math.round(((awaySnapshot?.gkRating || 0)) * 10) / 10,
          ps: mapPlayerStates(this.awayTeam, time === 0),
        },
      },
    });
  }

  // ==================== SET PIECE METHODS ====================

  /**
   * How a set-piece delivery was finished.
   *
   * `direct` is the exception, not the rule: a corner or an indirect free
   * kick is a cross, so the ball normally has to be headed/volleyed home by
   * somebody in the box. Only `direct` means the taker scored it himself.
   */
  private pickSetPieceTarget(
    attackingTeam: Team,
    taker: TacticalPlayer,
  ): { slot: TacticalPlayer; finish: SetPieceFinish } {
    const takerId = (taker.player as Player).id;
    const candidates = attackingTeam.players.filter(
      (p) => !p.isSentOff && !p.positionKey.includes('GK'),
    );

    const scoredCandidates: Array<{ slot: TacticalPlayer; weight: number }> = [];
    let totalWeight = 0;
    for (const p of candidates) {
      const player = p.player as Player;
      if (player.id === takerId) continue;
      // Attributes are flattened onto the player by
      // `SimulationPlayerAttributes` — no physical/mental/technical nesting.
      const strength = player.attributes.strength ?? 10;
      const positioning = player.attributes.positioning ?? 10;
      const finishing = player.attributes.finishing ?? 10;
      // Heading a corner is strength + timing first, finishing second —
      // that is why centre-backs score as many as strikers do.
      let score = strength * 1.4 + positioning * 1.0 + finishing * 0.5;
      const key = p.positionKey;
      if (key.startsWith('CF') || key.startsWith('ST')) score *= 1.3;
      else if (key.startsWith('CB')) score *= 1.15;
      else if (key.startsWith('WB') || key.startsWith('DM')) score *= 0.85;
      const weight = Math.pow(Math.max(score, 0.1), 3);
      scoredCandidates.push({ slot: p, weight });
      totalWeight += weight;
    }
    // Nobody else on the pitch (all sent off): the taker's ball is the goal.
    if (scoredCandidates.length === 0) return { slot: taker, finish: 'direct' };

    let rollTarget = Math.random() * totalWeight;
    let best = scoredCandidates[scoredCandidates.length - 1].slot;
    for (const entry of scoredCandidates) {
      rollTarget -= entry.weight;
      if (rollTarget <= 0) {
        best = entry.slot;
        break;
      }
    }

    // Who gets on the end of it decides the verb: centre-backs head corners,
    // strikers mix in volleys and tap-ins, everyone else is a header first.
    const key = best.positionKey;
    const roll = Math.random();
    let finish: SetPieceFinish = 'header';
    if (key.startsWith('CB')) {
      finish = roll < 0.85 ? 'header' : 'volley';
    } else if (key.startsWith('CF') || key.startsWith('ST')) {
      finish = roll < 0.55 ? 'header' : roll < 0.85 ? 'volley' : 'tap_in';
    } else {
      finish = roll < 0.75 ? 'header' : roll < 0.92 ? 'volley' : 'tap_in';
    }
    return { slot: best, finish };
  }

  /**
   * Resolve who finishes a corner / indirect free kick, and build the payload
   * the commentary needs.
   *
   * The taker used to be credited with the goal, which produced lines like
   * "Bo Han's corner curls in off the post" every few matches. A delivery is
   * a pass, so on a goal the target is the scorer and the taker is the
   * assister; `finish: 'direct'` is reserved for the rare ball that beats
   * everyone on its own.
   */
  private resolveSetPieceFinish(
    attackingTeam: Team,
    taker: TacticalPlayer,
    isGoal: boolean,
    directChance = 0.02,
  ): SetPieceAttack {
    const takerPlayer = taker.player as Player;
    const target = this.pickSetPieceTarget(attackingTeam, taker);

    const baseData = {
      takerName: takerPlayer.name,
      takerId: takerPlayer.id,
    };

    // Either the delivery beat everyone on its way in, or the taker is the
    // only player left: both end with the corner-taker scoring himself.
    if (
      target.finish === 'direct' ||
      (isGoal && Math.random() < directChance)
    ) {
      return {
        scorer: takerPlayer,
        targetId: null,
        finish: 'direct',
        data: {
          ...baseData,
          playerName: takerPlayer.name,
          finish: 'direct',
        },
      };
    }

    const scorer = target.slot.player as Player;
    return {
      scorer,
      targetId: scorer.id,
      finish: target.finish,
      data: {
        ...baseData,
        playerName: scorer.name,
        finish: target.finish,
        ...(isGoal
          ? { assistName: takerPlayer.name, assistId: takerPlayer.id }
          : {}),
      },
    };
  }

  /**
   * Credit a set-piece goal to its scorer.
   *
   * Open-play goals get their stats inside `recordAttackSequence`; set pieces
   * never pass through there, so before this the corner/FK/penalty scorer was
   * credited with nothing at all — the scoreboard moved and no player's
   * `goals` column did.
   */
  private recordSetPieceGoal(attack: SetPieceAttack, taker: Player): void {
    const scorerStats = this.playerMatchStats.get(attack.scorer.id);
    if (scorerStats) {
      scorerStats.goals++;
      scorerStats.shots++;
      if (scorerStats.goals === 3) {
        this.pendingHatTricks.push({
          playerId: attack.scorer.id,
          playerName: attack.scorer.name,
          goals: scorerStats.goals,
          minute: this.time,
        });
      }
    }
    if (taker.id !== attack.scorer.id) {
      const assistStats = this.playerMatchStats.get(taker.id);
      if (assistStats) assistStats.assists++;
    }
    this.knownPlayerIds.add(attack.scorer.id);
  }

  /**
   * Resolve a corner kick.
   *
   * 公式：duelProbability(attackScore, defenseScore, DUEL_PROFILES.corner)
   * - Attack = avgBoxAttack × 0.55 + kickerFK × 0.45（权重和 1.0）
   * - Defense = opponentAvgDef × 0.70 + gkAerialRating × 0.30（权重和 1.0）
   * - 对等双方时 r = 1.0，P = baseline = 0.18（由 DUEL_PROFILES.corner 统一管理）
   */
  private resolveCorner(attackingTeam: Team, defendingTeam: Team): void {
    const avgBoxAttack = attackingTeam.getAvgSetPieceAttack();
    const kicker = attackingTeam.getBestSetPieceTaker('corner');
    const opponentAvgDef = defendingTeam.getAvgSetPieceDefense();
    const gkRating = defendingTeam.getGoalkeeperAerialSetPieceRating();

    if (!kicker) return;

    const attCond =
      attackingTeam.getTeamConditionAvg() * attackingTeam.morale.conversionMult;
    const defCond =
      defendingTeam.getTeamConditionAvg() * defendingTeam.morale.conversionMult;

    const kickerAttrs = (kicker.player as Player).attributes;
    const kickerDelivery =
      (kickerAttrs.freeKicks ?? 10) * 0.7 +
      (kickerAttrs.passing ?? 10) * 0.2 +
      (kickerAttrs.composure ?? 10) * 0.1;

    const baseAttackScore =
      (avgBoxAttack * 0.55 + kickerDelivery * 0.45) * attCond;
    const baseDefenseScore = (opponentAvgDef * 0.7 + gkRating * 0.3) * defCond;

    // v3 Track B CRN for AERIAL_THREAT on attacking & defending sides
    const attAerial = findComboPartner(
      attackingTeam,
      (kicker.player as Player).id,
      ['AERIAL_THREAT'],
    );
    const defAerial = findCounterSpecialist(
      defendingTeam,
      ['AERIAL_THREAT'],
      undefined,
      true,
    );

    const boostedAttackScore =
      baseAttackScore *
      (attAerial
        ? 1 + scaleOverrideDelta(OVERRIDE_DELTAS.AERIAL_HEADER_ATT, attAerial.tier)
        : 1);
    const boostedDefenseScore =
      baseDefenseScore *
      (defAerial
        ? 1 + scaleOverrideDelta(OVERRIDE_DELTAS.AERIAL_HEADER_DEF, defAerial.tier)
        : 1);

    const crn = resolveWithCounterfactual(
      baseAttackScore,
      baseDefenseScore,
      boostedAttackScore,
      boostedDefenseScore,
      DUEL_PROFILES.corner,
    );
    const isGoal = crn.won;

    const kickerPlayer = kicker.player as Player;
    const attack = this.resolveSetPieceFinish(attackingTeam, kicker, isGoal);
    const cornerRec = new SpecialtyAttributionRecorder();
    const attSide = this.sideOf(attackingTeam);
    const defSide = this.sideOf(defendingTeam);

    if (crn.decisive) {
      if (crn.flippedToWin && attAerial && this.specialtyBudget.canEmitOverride(attSide)) {
        this.specialtyBudget.recordOverride(attSide);
        cornerRec.record(attAerial.player, 'corner_aerial', 'shooter', true, 1.0, {
          kind: 'override',
          scenarioCode: 'AERIAL_SET_PIECE',
          decisive: true,
        });
      } else if (
        crn.flippedToLoss &&
        defAerial &&
        this.specialtyBudget.canEmitOverride(defSide)
      ) {
        this.specialtyBudget.recordOverride(defSide);
        const isGk = defAerial.roleGroup === 'GK';
        cornerRec.record(
          defAerial.player,
          isGk ? 'aerial_claim' : 'aerial_clearance',
          isGk ? 'gk' : 'defender',
          true,
          1.0,
          {
            kind: 'override',
            scenarioCode: isGk ? 'AERIAL_CLAIM' : 'AERIAL_CLEARANCE',
            decisive: true,
          },
        );
      }
    }

    this.events.push({
      minute: this.time,
      clockSeconds: this.currentClockSeconds,
      type: isGoal ? 'goal' : 'corner',
      teamName: attackingTeam.name,
      playerId: isGoal ? attack.scorer.id : kickerPlayer.id,
      relatedPlayerId: isGoal
        ? attack.scorer.id === kickerPlayer.id
          ? undefined
          : kickerPlayer.id
        : (attack.targetId ?? undefined),
      data: {
        setPieceType: 'corner',
        attackScore: Math.round(boostedAttackScore * 100) / 100,
        defenseScore: Math.round(boostedDefenseScore * 100) / 100,
        probability: Math.round(crn.pWithSpec * 100) / 100,
        result: isGoal ? 'goal' : 'save',
        ...attack.data,
      },
      ...this.resolveSpecialtyAttribution(
        cornerRec,
        isGoal ? 'goal' : 'corner',
        { shooter: kicker },
      ),
    });

    if (isGoal) {
      this.recordSetPieceGoal(attack, kickerPlayer);
      this.generateSnapshotEvent(this.time);
    }

    const teamId = attackingTeam.teamId;
    this.updateSetPieceStats(teamId, 'corner');
  }

  private resolveIndirectFreeKick(
    attackingTeam: Team,
    defendingTeam: Team,
  ): void {
    const avgBoxAttack = attackingTeam.getAvgSetPieceAttack();
    const kicker = attackingTeam.getBestSetPieceTaker('free_kick');
    const opponentAvgDef = defendingTeam.getAvgSetPieceDefense();
    const gkRating = defendingTeam.getGoalkeeperAerialSetPieceRating();

    if (!kicker) return;

    const attCond =
      attackingTeam.getTeamConditionAvg() * attackingTeam.morale.conversionMult;
    const defCond =
      defendingTeam.getTeamConditionAvg() * defendingTeam.morale.conversionMult;

    const kickerAttrs = (kicker.player as Player).attributes;
    const kickerDelivery =
      (kickerAttrs.freeKicks ?? 10) * 0.7 +
      (kickerAttrs.passing ?? 10) * 0.2 +
      (kickerAttrs.composure ?? 10) * 0.1;

    const baseAttackScore =
      (avgBoxAttack * 0.5 + kickerDelivery * 0.5) * attCond;
    const baseDefenseScore = (opponentAvgDef * 0.7 + gkRating * 0.3) * defCond;

    const attAerial = findComboPartner(
      attackingTeam,
      (kicker.player as Player).id,
      ['AERIAL_THREAT'],
    );
    const defAerial = findCounterSpecialist(
      defendingTeam,
      ['AERIAL_THREAT'],
      undefined,
      true,
    );

    const boostedAttackScore =
      baseAttackScore *
      (attAerial
        ? 1 + scaleOverrideDelta(OVERRIDE_DELTAS.AERIAL_HEADER_ATT, attAerial.tier)
        : 1);
    const boostedDefenseScore =
      baseDefenseScore *
      (defAerial
        ? 1 + scaleOverrideDelta(OVERRIDE_DELTAS.AERIAL_HEADER_DEF, defAerial.tier)
        : 1);

    const crn = resolveWithCounterfactual(
      baseAttackScore,
      baseDefenseScore,
      boostedAttackScore,
      boostedDefenseScore,
      DUEL_PROFILES.indirectFreeKick,
    );
    const isGoal = crn.won;

    const kickerPlayer = kicker.player as Player;
    const attack = this.resolveSetPieceFinish(attackingTeam, kicker, isGoal, 0);
    const fkRec = new SpecialtyAttributionRecorder();
    const attSide = this.sideOf(attackingTeam);
    const defSide = this.sideOf(defendingTeam);

    if (crn.decisive) {
      if (crn.flippedToWin && attAerial && this.specialtyBudget.canEmitOverride(attSide)) {
        this.specialtyBudget.recordOverride(attSide);
        fkRec.record(attAerial.player, 'fk_aerial', 'shooter', true, 1.0, {
          kind: 'override',
          scenarioCode: 'AERIAL_SET_PIECE',
          decisive: true,
        });
      } else if (
        crn.flippedToLoss &&
        defAerial &&
        this.specialtyBudget.canEmitOverride(defSide)
      ) {
        this.specialtyBudget.recordOverride(defSide);
        const isGk = defAerial.roleGroup === 'GK';
        fkRec.record(
          defAerial.player,
          isGk ? 'aerial_claim' : 'aerial_clearance',
          isGk ? 'gk' : 'defender',
          true,
          1.0,
          {
            kind: 'override',
            scenarioCode: isGk ? 'AERIAL_CLAIM' : 'AERIAL_CLEARANCE',
            decisive: true,
          },
        );
      }
    }

    this.events.push({
      minute: this.time,
      clockSeconds: this.currentClockSeconds,
      type: isGoal ? 'goal' : 'free_kick',
      teamName: attackingTeam.name,
      playerId: isGoal ? attack.scorer.id : kickerPlayer.id,
      relatedPlayerId: isGoal
        ? attack.scorer.id === kickerPlayer.id
          ? undefined
          : kickerPlayer.id
        : attack.targetId ?? undefined,
      data: {
        setPieceType: 'indirect_free_kick',
        attackScore: Math.round(boostedAttackScore * 100) / 100,
        defenseScore: Math.round(boostedDefenseScore * 100) / 100,
        probability: Math.round(crn.pWithSpec * 100) / 100,
        result: isGoal ? 'goal' : 'save',
        ...attack.data,
      },
      ...this.resolveSpecialtyAttribution(
        fkRec,
        isGoal ? 'goal' : 'free_kick',
        { shooter: kicker },
      ),
    });

    if (isGoal) {
      this.recordSetPieceGoal(attack, kickerPlayer);
      this.generateSnapshotEvent(this.time);
    }

    const teamId = attackingTeam.teamId;
    this.updateSetPieceStats(teamId, 'indirect_fk');
  }

  private resolveDirectFreeKick(
    attackingTeam: Team,
    defendingTeam: Team,
  ): void {
    const kicker = attackingTeam.getBestSetPieceTaker('free_kick');
    const gk = defendingTeam.getGoalkeeper();

    if (!kicker || !gk) return;

    const kickerP = kicker.player as Player;
    const gkP = gk.player as Player;

    const fkAttCond =
      attackingTeam.getPlayerConditionMultiplier(kickerP) *
      attackingTeam.morale.conversionMult;
    const baseAttackScore =
      ((kickerP.attributes.freeKicks ?? 10) * 0.55 +
        (kickerP.attributes.finishing ?? 10) * 0.25 +
        (kickerP.attributes.composure ?? 10) * 0.2) *
      fkAttCond;

    const fkDefCond =
      defendingTeam.getPlayerConditionMultiplier(gkP) *
      defendingTeam.morale.conversionMult;
    const baseDefenseScore =
      ((gkP.attributes.gk_reflexes ?? 10) * 0.35 +
        (gkP.attributes.positioning ?? 10) * 0.25 +
        (gkP.attributes.gk_handling ?? 10) * 0.15 +
        (gkP.attributes.gk_aerial ?? 10) * 0.15 +
        (gkP.attributes.composure ?? 10) * 0.1) *
      fkDefCond;

    const kSpec = getActiveSpecialty(kickerP);
    const gSpec = getActiveSpecialty(gkP);

    const fkAttackScore =
      kSpec?.code === 'COMPOSED'
        ? baseAttackScore *
          (1 + scaleOverrideDelta(OVERRIDE_DELTAS.COMPOSED_FK, kSpec.tier))
        : baseAttackScore;

    let gkDelta = 0;
    let gkScenario: string | undefined;
    if (gSpec?.code === 'WALL') {
      gkDelta = scaleOverrideDelta(OVERRIDE_DELTAS.WALL_GK_SAVE, gSpec.tier);
      gkScenario = 'MIRACLE_SAVE';
    } else if (gSpec?.code === 'COMPOSED' && this.time >= 75) {
      gkDelta = scaleOverrideDelta(OVERRIDE_DELTAS.COMPOSED_GK_CLUTCH, gSpec.tier);
      gkScenario = 'CLUTCH_FK_SAVE';
    }
    const defenseScore = baseDefenseScore * (1 + gkDelta);

    const crn = resolveWithCounterfactual(
      baseAttackScore,
      baseDefenseScore,
      fkAttackScore,
      defenseScore,
      DUEL_PROFILES.directFreeKick,
    );
    const isGoal = crn.won;

    const fkRecorder = new SpecialtyAttributionRecorder();
    const attSide = this.sideOf(attackingTeam);
    const defSide = this.sideOf(defendingTeam);
    if (crn.decisive) {
      if (
        crn.flippedToWin &&
        kSpec?.code === 'COMPOSED' &&
        this.specialtyBudget.canEmitOverride(attSide)
      ) {
        this.specialtyBudget.recordOverride(attSide);
        fkRecorder.record(kickerP, 'shot_fk', 'shooter', true, 1.0, {
          kind: 'override',
          scenarioCode: 'CLUTCH_FK',
          decisive: true,
        });
      } else if (
        crn.flippedToLoss &&
        gSpec &&
        gkScenario &&
        this.specialtyBudget.canEmitOverride(defSide)
      ) {
        this.specialtyBudget.recordOverride(defSide);
        fkRecorder.record(gkP, 'gk_save', 'gk', true, 1.0, {
          kind: 'override',
          scenarioCode: gkScenario,
          decisive: true,
        });
      }
    }

    this.events.push({
      minute: this.time,
      clockSeconds: this.currentClockSeconds,
      type: isGoal ? 'goal' : 'free_kick',
      teamName: attackingTeam.name,
      playerId: kickerP.id,
      data: {
        setPieceType: 'direct_free_kick',
        attackScore: Math.round(fkAttackScore * 100) / 100,
        defenseScore: Math.round(defenseScore * 100) / 100,
        probability: Math.round(crn.pWithSpec * 100) / 100,
        result: isGoal ? 'goal' : 'save',
        takerName: kickerP.name,
        takerId: kickerP.id,
        playerName: kickerP.name,
        finish: 'direct',
      },
      ...this.resolveSpecialtyAttribution(
        fkRecorder,
        isGoal ? 'goal' : 'free_kick',
        { shooter: kicker },
      ),
    });

    if (isGoal) {
      this.recordSetPieceGoal(
        { scorer: kickerP, targetId: null, finish: 'direct', data: {} },
        kickerP,
      );
      this.generateSnapshotEvent(this.time);
    }

    const teamId = attackingTeam.teamId;
    this.updateSetPieceStats(teamId, 'direct_fk');
  }

  private resolvePenalty(foulingTeam: Team, attackingTeam: Team): void {
    const kicker = attackingTeam.getBestSetPieceTaker('penalty');
    const gk = foulingTeam.getGoalkeeper();

    if (!kicker || !gk) return;

    const kickerP = kicker.player as Player;
    const gkP = gk.player as Player;

    const kickerPenCond =
      ConditionSystem.calculatePenaltyMultiplier(
        kickerP.form,
        kickerP.experience,
      ) *
      ((kickerP as any).injuryPenalty ?? 1.0) *
      attackingTeam.morale.conversionMult;

    const baseAttackScore =
      ((kickerP.attributes.penalties ?? 10) * 0.55 +
        (kickerP.attributes.finishing ?? 10) * 0.25 +
        (kickerP.attributes.composure ?? 10) * 0.2) *
      kickerPenCond;

    const gkPenCond =
      ConditionSystem.calculatePenaltyMultiplier(gkP.form, gkP.experience) *
      ((gkP as any).injuryPenalty ?? 1.0) *
      foulingTeam.morale.conversionMult;
    const baseDefenseScore =
      ((gkP.attributes.gk_reflexes ?? 10) * 0.45 +
        (gkP.attributes.gk_handling ?? 10) * 0.15 +
        (gkP.attributes.positioning ?? 10) * 0.15 +
        (gkP.attributes.composure ?? 10) * 0.15 +
        (gkP.attributes.gk_aerial ?? 10) * 0.1) *
      gkPenCond;

    const kSpec = getActiveSpecialty(kickerP);
    const gSpec = getActiveSpecialty(gkP);

    const finalAttackScore =
      kSpec?.code === 'COMPOSED'
        ? baseAttackScore *
          (1 + scaleOverrideDelta(OVERRIDE_DELTAS.COMPOSED_PENALTY, kSpec.tier))
        : baseAttackScore;

    let gkDelta = 0;
    let gkScenario: string | undefined;
    if (gSpec?.code === 'WALL') {
      gkDelta = scaleOverrideDelta(OVERRIDE_DELTAS.WALL_GK_SAVE, gSpec.tier);
      gkScenario = 'MIRACLE_SAVE';
    } else if (gSpec?.code === 'COMPOSED') {
      gkDelta = scaleOverrideDelta(OVERRIDE_DELTAS.COMPOSED_GK_CLUTCH, gSpec.tier);
      gkScenario = 'CLUTCH_PENALTY_SAVE';
    }
    const defenseScore = baseDefenseScore * (1 + gkDelta);

    const crn = resolveWithCounterfactual(
      baseAttackScore,
      baseDefenseScore,
      finalAttackScore,
      defenseScore,
      DUEL_PROFILES.penalty,
    );
    const isGoal = crn.won;

    const penaltyRecorder = new SpecialtyAttributionRecorder();
    const attSide = this.sideOf(attackingTeam);
    const defSide = this.sideOf(foulingTeam);
    if (crn.decisive) {
      if (
        crn.flippedToWin &&
        kSpec?.code === 'COMPOSED' &&
        this.specialtyBudget.canEmitOverride(attSide)
      ) {
        this.specialtyBudget.recordOverride(attSide);
        penaltyRecorder.record(kickerP, 'shot_penalty', 'shooter', true, 1.0, {
          kind: 'override',
          scenarioCode: 'CLUTCH_PENALTY',
          decisive: true,
        });
      } else if (
        crn.flippedToLoss &&
        gSpec &&
        gkScenario &&
        this.specialtyBudget.canEmitOverride(defSide)
      ) {
        this.specialtyBudget.recordOverride(defSide);
        penaltyRecorder.record(gkP, 'gk_save', 'gk', true, 1.0, {
          kind: 'override',
          scenarioCode: gkScenario,
          decisive: true,
        });
      }
    }

    this.events.push({
      minute: this.time,
      clockSeconds: this.currentClockSeconds,
      type: isGoal ? 'goal' : 'penalty_miss',
      teamName: attackingTeam.name,
      playerId: kickerP.id,
      data: {
        setPieceType: 'penalty',
        attackScore: Math.round(finalAttackScore * 100) / 100,
        defenseScore: Math.round(defenseScore * 100) / 100,
        probability: Math.round(crn.pWithSpec * 100) / 100,
        result: isGoal ? 'goal' : 'save',
        takerName: kickerP.name,
        takerId: kickerP.id,
        playerName: kickerP.name,
        finish: 'direct',
      },
      ...this.resolveSpecialtyAttribution(
        penaltyRecorder,
        isGoal ? 'goal' : 'penalty_miss',
        { shooter: kicker },
      ),
    });

    if (isGoal) {
      this.recordSetPieceGoal(
        { scorer: kickerP, targetId: null, finish: 'direct', data: {} },
        kickerP,
      );
      this.generateSnapshotEvent(this.time);
    }

    const teamId = attackingTeam.teamId;
    this.updateSetPieceStats(teamId, 'penalty');
  }

  // ==================== SPECIALTY V3 ENGINE CORE ====================

  /**
   * Resolve an open-play shot using Track B Common Random Numbers (CRN)
   * counterfactual evaluation so decisive overrides only highlight when a
   * specialty actually flips the duel outcome.
   */
  private resolveShotWithV3Overrides(
    shooter: TacticalPlayer,
    gk: TacticalPlayer | undefined,
    shotType: ShotType,
    baseShootRating: number,
    baseGkRating: number,
    attackingTeam: Team,
    defendingTeam: Team,
    lane: Lane,
    recorder: SpecialtyAttributionRecorder,
    isLongShot: boolean,
  ): { shotResult: 'goal' | 'save' | 'blocked' | 'miss' } {
    const shooterPlayer = shooter.player as Player;
    const gkPlayer = gk?.player as Player | undefined;
    const sSpec = getActiveSpecialty(shooterPlayer);
    const gSpec = getActiveSpecialty(gkPlayer);

    const attSide = this.sideOf(attackingTeam);
    const defSide = this.sideOf(defendingTeam);
    const scoreDiff =
      attSide === 'home'
        ? this.homeScore - this.awayScore
        : this.awayScore - this.homeScore;

    // 1. Compute specialty-boosted shooter rating
    let attDelta = 0;
    let attScenario: string | undefined;
    let attEffect = 'shot_finish';
    if (sSpec) {
      if (shotType === ShotType.HEADER && sSpec.code === 'AERIAL_THREAT') {
        attDelta = scaleOverrideDelta(OVERRIDE_DELTAS.AERIAL_HEADER_ATT, sSpec.tier);
        attScenario = 'AERIAL_FINISH';
        attEffect = 'shot_header';
      } else if (
        (shotType === ShotType.NORMAL ||
          shotType === ShotType.ONE_ON_ONE ||
          shotType === ShotType.REBOUND) &&
        sSpec.code === 'POACHER'
      ) {
        attDelta = scaleOverrideDelta(OVERRIDE_DELTAS.POACHER_FINISH, sSpec.tier);
        attScenario = 'POACHER_CLINICAL_FINISH';
        attEffect = 'shot_poacher';
      } else if (
        shotType === ShotType.NORMAL &&
        sSpec.code === 'PHYSICAL_BEAST'
      ) {
        const base =
          this.time >= 70
            ? OVERRIDE_DELTAS.PHYSICAL_LATE_FINISH
            : OVERRIDE_DELTAS.PHYSICAL_FINISH;
        attDelta = scaleOverrideDelta(base, sSpec.tier);
        attScenario = this.time >= 70 ? 'BEAST_LATE_OVERPOWER' : 'BEAST_FINISH';
        attEffect = 'shot_physical';
      } else if (
        sSpec.code === 'COMPOSED' &&
        this.time >= 75 &&
        Math.abs(scoreDiff) <= 1
      ) {
        attDelta = scaleOverrideDelta(
          OVERRIDE_DELTAS.COMPOSED_LATE_FINISH,
          sSpec.tier,
        );
        attScenario = 'CLUTCH_EQUALIZER_OR_WINNER';
        attEffect = 'shot_clutch';
      }
    }

    // 2. Compute specialty-boosted GK / header-defense rating
    let defDelta = 0;
    let defScenario: string | undefined;
    let defHolderPlayer: Player | undefined = gkPlayer;
    let defHolderRole: 'gk' | 'defender' = 'gk';
    let defEffect = 'gk_save';

    if (shotType === ShotType.HEADER) {
      const defAerial = findCounterSpecialist(
        defendingTeam,
        ['AERIAL_THREAT'],
        MatchEngine.mirrorLane(lane),
        true,
      );
      if (defAerial) {
        defDelta = scaleOverrideDelta(
          OVERRIDE_DELTAS.AERIAL_HEADER_DEF,
          defAerial.tier,
        );
        defHolderPlayer = defAerial.player;
        defHolderRole = defAerial.roleGroup === 'GK' ? 'gk' : 'defender';
        defScenario =
          defAerial.roleGroup === 'GK' ? 'AERIAL_CLAIM' : 'AERIAL_CLEARANCE';
        defEffect = 'defensive_header';
      }
    }

    if (defDelta === 0 && gSpec && gkPlayer) {
      if (gSpec.code === 'WALL') {
        defDelta = scaleOverrideDelta(OVERRIDE_DELTAS.WALL_GK_SAVE, gSpec.tier);
        defScenario = 'MIRACLE_SAVE';
      } else if (
        gSpec.code === 'COMPOSED' &&
        (shotType === ShotType.ONE_ON_ONE || this.time >= 75)
      ) {
        defDelta = scaleOverrideDelta(
          OVERRIDE_DELTAS.COMPOSED_GK_CLUTCH,
          gSpec.tier,
        );
        defScenario = 'CLUTCH_GK_SAVE';
      }
    }

    const boostedShoot = baseShootRating * (1 + attDelta);
    const boostedGk = baseGkRating * (1 + defDelta);
    const shotConfig = SHOT_TYPE_CONFIG[shotType];

    const crn = resolveWithCounterfactual(
      baseShootRating,
      baseGkRating,
      boostedShoot,
      boostedGk,
      { baseline: shotConfig.baseline, ...SHOT_DUEL_CURVE },
    );

    if (crn.decisive) {
      if (
        crn.flippedToWin &&
        attScenario &&
        this.specialtyBudget.canEmitOverride(attSide)
      ) {
        this.specialtyBudget.recordOverride(attSide);
        recorder.record(shooterPlayer, attEffect, 'shooter', false, 1.0, {
          kind: 'override',
          scenarioCode: attScenario,
          decisive: true,
        });
      } else if (
        crn.flippedToLoss &&
        defHolderPlayer &&
        defScenario &&
        this.specialtyBudget.canEmitOverride(defSide)
      ) {
        this.specialtyBudget.recordOverride(defSide);
        recorder.record(defHolderPlayer, defEffect, defHolderRole, false, 1.0, {
          kind: 'override',
          scenarioCode: defScenario,
          decisive: true,
        });
      }
    }

    if (crn.won) {
      // Check defending WALL outfield block (HEROIC_BLOCK) on non-headers
      if (shotType !== ShotType.HEADER) {
        const wallDef = findCounterSpecialist(
          defendingTeam,
          ['WALL'],
          MatchEngine.mirrorLane(lane),
          false,
        );
        if (wallDef && this.specialtyBudget.canEmitOverride(defSide)) {
          const blockProb =
            OVERRIDE_DELTAS.WALL_DEF_BLOCK_PROB *
            getTierTriggerWeight(wallDef.tier);
          if (Math.random() < blockProb) {
            this.specialtyBudget.recordOverride(defSide);
            recorder.record(
              wallDef.player,
              'heroic_block',
              'defender',
              true,
              1.0,
              {
                kind: 'override',
                scenarioCode: 'HEROIC_BLOCK',
                decisive: true,
                partnerPlayerId: shooterPlayer.id,
              },
            );
            return { shotResult: 'blocked' };
          }
        }
      }
      return { shotResult: 'goal' };
    }

    if (isLongShot) {
      const missRoll = Math.random();
      if (missRoll < 0.15) return { shotResult: 'blocked' };
      if (missRoll < 0.5) return { shotResult: 'save' };
      return { shotResult: 'miss' };
    }

    return {
      shotResult: Math.random() < 0.15 ? 'blocked' : 'save',
    };
  }

  /**
   * Post-shot POACHER rebound chain (`CLINICAL_REBOUND`): immediately follows
   * a saved or blocked open-play shot with an opportunistic rebound attempt.
   */
  private tryPoacherReboundChain(
    attackingTeam: Team,
    defendingTeam: Team,
    lane: Lane,
    prevShooter: TacticalPlayer,
  ): void {
    let bestPoacher: { tp: TacticalPlayer; tierWeight: number } | null = null;
    for (const tp of attackingTeam.players) {
      if (tp.isSentOff) continue;
      const p = tp.player as Player;
      const spec = getActiveSpecialty(p);
      if (!spec || spec.code !== 'POACHER') continue;
      const roleGroup = resolveRoleGroup(tp.positionKey, tp.lineupSlotKey);
      if (getRoleFit('POACHER', roleGroup) <= 0) continue;
      if (!this.specialtyBudget.canPlayerTriggerProactive(p.id, this.time)) {
        continue;
      }
      const tw = getTierTriggerWeight(spec.tier) * (roleGroup === 'ATT' ? 1.0 : 0.6);
      if (!bestPoacher || tw > bestPoacher.tierWeight) {
        bestPoacher = { tp, tierWeight: tw };
      }
    }
    if (!bestPoacher) return;

    const triggerProb =
      OVERRIDE_DELTAS.POACHER_REBOUND_CHAIN_PROB * bestPoacher.tierWeight;
    if (Math.random() >= triggerProb) return;

    const poacherPlayer = bestPoacher.tp.player as Player;
    this.specialtyBudget.recordProactiveTrigger(poacherPlayer.id, this.time);

    const rec = new SpecialtyAttributionRecorder();
    rec.record(poacherPlayer, 'clinical_rebound', 'shooter', true, 1.0, {
      kind: 'signature',
      scenarioCode: 'CLINICAL_REBOUND',
      partnerPlayerId: (prevShooter.player as Player).id,
    });

    const gk = defendingTeam.getGoalkeeper();
    const gkRating = gk ? defendingTeam.getSnapshot()?.gkRating || 100 : 100;
    const shotVariance = Math.random();
    const baseShoot =
      this.calculateReboundRating(poacherPlayer) *
      attackingTeam.getPlayerConditionMultiplier(poacherPlayer) *
      attackingTeam.morale.conversionMult *
      (0.85 + shotVariance * 0.4);

    // Check GK counter (WALL / COMPOSED second-reaction save)
    const gkPlayer = gk?.player as Player | undefined;
    const gkSpec = getActiveSpecialty(gkPlayer);
    let boostedGk = gkRating;
    if (gkSpec && (gkSpec.code === 'WALL' || gkSpec.code === 'COMPOSED')) {
      boostedGk *=
        1 + scaleOverrideDelta(OVERRIDE_DELTAS.WALL_GK_SAVE, gkSpec.tier);
    }

    const crn = resolveWithCounterfactual(
      baseShoot,
      gkRating,
      baseShoot,
      boostedGk,
      {
        baseline: SHOT_TYPE_CONFIG[ShotType.REBOUND].baseline,
        ...SHOT_DUEL_CURVE,
      },
    );

    const defSide = this.sideOf(defendingTeam);
    let shotResult: 'goal' | 'save' | 'blocked' = crn.won ? 'goal' : 'save';
    if (!crn.won && crn.decisive && gkPlayer && gkSpec && this.specialtyBudget.canEmitOverride(defSide)) {
      this.specialtyBudget.recordOverride(defSide);
      rec.record(gkPlayer, 'double_save', 'gk', true, 1.0, {
        kind: 'counter',
        scenarioCode: 'DOUBLE_SAVE_VS_POACHER',
        decisive: true,
        partnerPlayerId: poacherPlayer.id,
      });
      // Re-rank: GK counter wins the headline attribution
      shotResult = 'save';
    } else if (!crn.won && Math.random() < 0.1) {
      shotResult = 'blocked';
    }

    const attackingSide = this.sideOf(attackingTeam);
    this.recordAttackSequence({
      lane,
      midfieldLane: lane,
      attackingSide,
      attackType: AttackType.SHORT_PASS,
      midfieldBattle: {
        homeStrength: 50,
        awayStrength: 50,
        winner: attackingSide,
        probability: 0.5,
      },
      attackPush: {
        attackPower: 50,
        defensePower: 50,
        success: true,
        attackingPlayer: bestPoacher.tp,
        defendingPlayer: null,
        probability: 1.0,
        attackerComposite: null,
        defenderComposite: null,
        playerMarginal: 0,
      },
      shot: {
        result: shotResult,
        shotType: ShotType.REBOUND,
        shooter: bestPoacher.tp,
        assist: null,
        shotQuality: Math.round(shotVariance * 100),
        gkRating,
      },
      specialtyRecorder: rec,
    });
  }

  /**
   * Track A: Execute a proactive specialty signature sequence (substitutes for
   * a regular key-moment attack).
   */
  private executeProactiveSpecialtyEvent(): boolean {
    const picked = pickProactiveCandidate({
      homeTeam: this.homeTeam,
      awayTeam: this.awayTeam,
      minute: this.time,
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      weather: this.weather,
      homeTactic: this.homeTactics.teamTactic,
      awayTactic: this.awayTactics.teamTactic,
      homeDefLine: this.homeTactics.defensiveLine,
      awayDefLine: this.awayTactics.defensiveLine,
      budget: this.specialtyBudget,
    });
    if (!picked) return false;

    const { team, opponent, side, tacticalPlayer, player, code, tier, roleGroup, isWide, slotLane } =
      picked;
    this.specialtyBudget.recordProactiveTrigger(player.id, this.time);

    const lane: Lane =
      slotLane !== 'any' && slotLane !== 'center'
        ? slotLane
        : isWide
          ? Math.random() < 0.5
            ? 'left'
            : 'right'
          : 'center';
    const oppMirrorLane = MatchEngine.mirrorLane(lane);
    const defSide = this.sideOf(opponent);
    const rec = new SpecialtyAttributionRecorder();

    const emitTurnoverCounter = (
      defender: { tacticalPlayer: TacticalPlayer; player: Player; code: string },
      scenarioCode: string,
      via: string,
      isCounter: boolean,
    ) => {
      this.teamCounters[defSide].interceptions++;
      const cRec = new SpecialtyAttributionRecorder();
      cRec.record(defender.player, scenarioCode.toLowerCase(), 'tackler', true, 1.0, {
        kind: isCounter ? 'counter' : 'signature',
        scenarioCode,
        partnerPlayerId: isCounter ? player.id : undefined,
      });
      this.events.push({
        minute: this.time,
        clockSeconds: this.currentClockSeconds,
        type: 'turnover',
        teamName: opponent.name,
        playerId: player.id,
        relatedPlayerId: defender.player.id,
        lane,
        data: {
          via,
          lane,
          playerName: player.name,
          defenderName: defender.player.name,
          tacklerName: defender.player.name,
        },
        specialtyContributions: cRec.snapshot(),
      });
    };

    const runProactiveShot = (
      shooterTp: TacticalPlayer,
      assisterTp: TacticalPlayer | null,
      shotType: ShotType,
      attackType: AttackType,
      scenarioCode: string,
      boostFactor: number,
      kind: 'signature' | 'combo' = 'signature',
      partnerId?: number,
    ) => {
      const shooterP = shooterTp.player as Player;
      const gk = opponent.getGoalkeeper();
      const gkRating = gk ? opponent.getSnapshot()?.gkRating || 100 : 100;
      const shotVariance = Math.random();

      let raw = 0;
      if (shotType === ShotType.HEADER) raw = this.calculateHeaderRating(shooterP);
      else if (shotType === ShotType.ONE_ON_ONE) raw = this.calculateOneOnOneRating(shooterP);
      else if (shotType === ShotType.REBOUND) raw = this.calculateReboundRating(shooterP);
      else raw = this.calculateShootRating(shooterP);

      const baseShoot =
        raw *
        boostFactor *
        team.getPlayerConditionMultiplier(shooterP) *
        team.morale.conversionMult *
        (0.78 + shotVariance * 0.44);

      if (kind === 'combo' && assisterTp) {
        const assisterP = assisterTp.player as Player;
        rec.record(assisterP, scenarioCode.toLowerCase(), 'assister', false, 1.0, {
          kind: 'combo',
          scenarioCode,
          partnerPlayerId: shooterP.id,
        });
        rec.record(shooterP, scenarioCode.toLowerCase(), 'shooter', true, 1.0, {
          kind: 'combo',
          scenarioCode,
          partnerPlayerId: assisterP.id,
        });
      } else {
        rec.record(player, scenarioCode.toLowerCase(), shooterP.id === player.id ? 'shooter' : 'assister', true, 1.0, {
          kind: 'signature',
          scenarioCode,
          partnerPlayerId: partnerId,
        });
      }

      const outcome = this.resolveShotWithV3Overrides(
        shooterTp,
        gk,
        shotType,
        baseShoot,
        gkRating,
        team,
        opponent,
        lane,
        rec,
        false,
      );

      this.recordAttackSequence({
        lane,
        midfieldLane: lane,
        attackingSide: side,
        attackType,
        midfieldBattle: {
          homeStrength: 50,
          awayStrength: 50,
          winner: side,
          probability: 0.5,
        },
        attackPush: {
          attackPower: 55,
          defensePower: 45,
          success: true,
          attackingPlayer: tacticalPlayer,
          defendingPlayer: null,
          probability: 1.0,
          attackerComposite: null,
          defenderComposite: null,
          playerMarginal: 0,
        },
        shot: {
          result: outcome.shotResult,
          shotType,
          shooter: shooterTp,
          assist: assisterTp,
          shotQuality: Math.round(shotVariance * 100),
          gkRating,
        },
        specialtyRecorder: rec,
      });

      if (
        code !== 'POACHER' &&
        (outcome.shotResult === 'save' || outcome.shotResult === 'blocked')
      ) {
        this.tryPoacherReboundChain(team, opponent, lane, shooterTp);
      }
    };

    const tierScale = getTierTriggerWeight(tier);

    switch (code) {
      case 'SPEEDSTER': {
        if (roleGroup === 'DEF' || roleGroup === 'GK') {
          const oppAtt = this.selectShooter(opponent, { phase: 'normal' });
          const oppPlayer = oppAtt?.player as Player | undefined;
          const scenarioCode = roleGroup === 'GK' ? 'SWEEPER_INTERCEPT' : 'RECOVERY_TACKLE';
          this.teamCounters[side].interceptions++;
          rec.record(
            player,
            scenarioCode.toLowerCase(),
            roleGroup === 'GK' ? 'gk' : 'tackler',
            true,
            1.0,
            { kind: 'signature', scenarioCode, partnerPlayerId: oppPlayer?.id },
          );
          this.events.push({
            minute: this.time,
            clockSeconds: this.currentClockSeconds,
            type: 'turnover',
            teamName: team.name,
            playerId: oppPlayer?.id,
            relatedPlayerId: player.id,
            lane,
            data: {
              via: roleGroup === 'GK' ? 'sweeper' : 'recovery',
              lane,
              playerName: oppPlayer?.name,
              defenderName: player.name,
              tacklerName: player.name,
            },
            specialtyContributions: rec.snapshot(),
          });
          return true;
        }
        // ATT/MID: SPEED_BURST — check WALL/SPEEDSTER counter
        const counter = findCounterSpecialist(
          opponent,
          ['WALL', 'SPEEDSTER'],
          oppMirrorLane,
          true,
        );
        if (
          counter &&
          Math.random() < 0.28 * getTierTriggerWeight(counter.tier)
        ) {
          emitTurnoverCounter(
            counter,
            counter.roleGroup === 'GK'
              ? 'SWEEPER_INTERCEPT'
              : counter.code === 'SPEEDSTER'
                ? 'RECOVERY_TACKLE'
                : 'LOCKDOWN_STOP',
            'counter',
            true,
          );
          return true;
        }
        const isOneOnOne = Math.random() < 0.7;
        const shooterTp = isOneOnOne
          ? tacticalPlayer
          : this.selectShooter(team, { phase: 'counter', attackType: AttackType.CROSS });
        runProactiveShot(
          shooterTp,
          shooterTp === tacticalPlayer ? null : tacticalPlayer,
          isOneOnOne ? ShotType.ONE_ON_ONE : ShotType.NORMAL,
          isOneOnOne ? AttackType.THROUGH_PASS : AttackType.CROSS,
          'SPEED_BURST',
          1 + 0.08 * tierScale,
        );
        return true;
      }

      case 'PLAYMAKER': {
        if (isWide) {
          const comboAerial = findComboPartner(team, player.id, ['AERIAL_THREAT']);
          const counterAerial = findCounterSpecialist(
            opponent,
            ['AERIAL_THREAT'],
            oppMirrorLane,
            true,
          );
          if (
            counterAerial &&
            Math.random() < 0.25 * getTierTriggerWeight(counterAerial.tier)
          ) {
            emitTurnoverCounter(
              counterAerial,
              counterAerial.roleGroup === 'GK' ? 'AERIAL_CLAIM' : 'AERIAL_CLEARANCE',
              'aerial',
              true,
            );
            return true;
          }
          const targetTp = comboAerial
            ? comboAerial.tacticalPlayer
            : this.selectShooter(team, { shotType: ShotType.HEADER, attackType: AttackType.CROSS });
          runProactiveShot(
            targetTp,
            tacticalPlayer,
            ShotType.HEADER,
            AttackType.CROSS,
            comboAerial ? 'COMBO_PINPOINT_HEADER' : 'PINPOINT_CROSS',
            1 + (comboAerial ? 0.14 : 0.08) * tierScale,
            comboAerial ? 'combo' : 'signature',
          );
          return true;
        }

        // Central MID / ATT / DEF / GK
        const counter = findCounterSpecialist(
          opponent,
          ['TACKLER', 'SPEEDSTER'],
          oppMirrorLane,
          true,
        );
        if (
          counter &&
          Math.random() < 0.26 * getTierTriggerWeight(counter.tier)
        ) {
          emitTurnoverCounter(
            counter,
            counter.roleGroup === 'GK' ? 'SWEEPER_INTERCEPT' : 'CLEAN_INTERCEPT_COUNTER',
            'intercept',
            true,
          );
          return true;
        }
        const comboRunner = findComboPartner(team, player.id, ['SPEEDSTER', 'POACHER']);
        const targetTp = comboRunner
          ? comboRunner.tacticalPlayer
          : this.selectShooter(team, { shotType: ShotType.ONE_ON_ONE, attackType: AttackType.THROUGH_PASS });
        const scenarioCode =
          roleGroup === 'DEF' || roleGroup === 'GK'
            ? 'LONG_SWITCH_LAUNCH'
            : comboRunner
              ? 'COMBO_THROUGH_RUN'
              : 'KILLER_THROUGH_BALL';
        runProactiveShot(
          targetTp,
          tacticalPlayer,
          ShotType.ONE_ON_ONE,
          AttackType.THROUGH_PASS,
          scenarioCode,
          1 + (comboRunner ? 0.14 : 0.08) * tierScale,
          comboRunner ? 'combo' : 'signature',
        );
        return true;
      }

      case 'DRIBBLER': {
        const counter = findCounterSpecialist(
          opponent,
          ['TACKLER', 'WALL'],
          oppMirrorLane,
          false,
        );
        if (
          counter &&
          Math.random() < 0.3 * getTierTriggerWeight(counter.tier)
        ) {
          emitTurnoverCounter(
            counter,
            counter.code === 'TACKLER' ? 'CLEAN_INTERCEPT_COUNTER' : 'LOCKDOWN_STOP',
            'tackle',
            true,
          );
          return true;
        }
        // 35% FOUL_DRAWER (yellow card + FK / penalty)
        if (Math.random() < 0.35) {
          const foulerTp =
            this.pickPlayerBySlotWeight(opponent, PUSH_DEFENDER_WEIGHT[lane]) ??
            opponent.players.find((p) => !p.isSentOff && p.positionKey !== 'GK');
          if (foulerTp) {
            const foulerP = foulerTp.player as Player;
            const prevYellows = foulerTp.yellowCards || 0;
            foulerTp.yellowCards = prevYellows + 1;
            const isSecondYellow = prevYellows >= 1;
            if (isSecondYellow) {
              opponent.sendOffPlayer(foulerP.id);
              foulerTp.isSentOff = true;
              this.halfStats.redCards += 1;
            } else {
              this.halfStats.yellowCards += 1;
            }
            if (defSide === 'home') this.matchStats.foulStats.home += 1;
            else this.matchStats.foulStats.away += 1;
            this.halfStats.fouls += 1;

            rec.record(player, 'foul_drawer', 'fouled', true, 1.0, {
              kind: 'signature',
              scenarioCode: 'FOUL_DRAWER',
              partnerPlayerId: foulerP.id,
            });
            this.events.push({
              minute: this.time,
              clockSeconds: this.currentClockSeconds,
              type: isSecondYellow ? 'red_card' : 'yellow_card',
              teamName: opponent.name,
              playerId: foulerP.id,
              relatedPlayerId: player.id,
              lane,
              data: {
                playerName: foulerP.name,
                fouledPlayerName: player.name,
                lane,
              },
              specialtyContributions: rec.snapshot(),
            });
            if (isSecondYellow) {
              opponent.updateSnapshot(this.time, this.getTacticsForTeam(opponent).pitchWidth);
              this.generateSnapshotEvent(this.time);
            }
            if (lane === 'center' && Math.random() < 0.35) {
              this.resolvePenalty(opponent, team);
            } else {
              this.resolveDirectFreeKick(team, opponent);
            }
            return true;
          }
        }
        runProactiveShot(
          tacticalPlayer,
          null,
          ShotType.NORMAL,
          AttackType.DRIBBLE,
          'ANKLE_BREAKER_RUN',
          1 + 0.1 * tierScale,
        );
        return true;
      }

      case 'AERIAL_THREAT': {
        if (roleGroup === 'GK') {
          const oppAtt = this.selectShooter(opponent, { shotType: ShotType.HEADER });
          const oppP = oppAtt?.player as Player | undefined;
          this.teamCounters[side].interceptions++;
          rec.record(player, 'aerial_claim', 'gk', true, 1.0, {
            kind: 'signature',
            scenarioCode: 'AERIAL_CLAIM',
            partnerPlayerId: oppP?.id,
          });
          this.events.push({
            minute: this.time,
            clockSeconds: this.currentClockSeconds,
            type: 'turnover',
            teamName: team.name,
            playerId: oppP?.id,
            relatedPlayerId: player.id,
            lane: 'center',
            data: {
              via: 'aerial_claim',
              lane: 'center',
              playerName: oppP?.name,
              defenderName: player.name,
              tacklerName: player.name,
            },
            specialtyContributions: rec.snapshot(),
          });
          return true;
        }
        const counterAerial = findCounterSpecialist(
          opponent,
          ['AERIAL_THREAT'],
          oppMirrorLane,
          true,
        );
        if (
          counterAerial &&
          Math.random() < 0.28 * getTierTriggerWeight(counterAerial.tier)
        ) {
          emitTurnoverCounter(
            counterAerial,
            counterAerial.roleGroup === 'GK' ? 'AERIAL_CLAIM' : 'AERIAL_CLEARANCE',
            'aerial',
            true,
          );
          return true;
        }
        const assister = this.selectAssist(team, tacticalPlayer, 'CROSS');
        runProactiveShot(
          tacticalPlayer,
          assister,
          ShotType.HEADER,
          AttackType.CROSS,
          roleGroup === 'MID' ? 'AERIAL_MIDFIELD_WIN' : 'AERIAL_BOMBARD',
          1 + 0.1 * tierScale,
        );
        return true;
      }

      case 'TACKLER': {
        const oppAtt = this.selectShooter(opponent, { phase: 'normal' });
        const oppP = oppAtt?.player as Player | undefined;
        this.teamCounters[side].tackles++;
        this.teamCounters[side].interceptions++;
        const stats = this.playerMatchStats.get(player.id);
        if (stats) stats.tackles++;
        const scenarioCode =
          roleGroup === 'ATT' ? 'HIGH_PRESS_STEAL' : 'CLEAN_INTERCEPT_COUNTER';
        const triggersCounterShot =
          Math.random() < (roleGroup === 'ATT' ? 0.75 : 0.45);
        if (!triggersCounterShot) {
          rec.record(player, scenarioCode.toLowerCase(), 'tackler', true, 1.0, {
            kind: 'signature',
            scenarioCode,
            partnerPlayerId: oppP?.id,
          });
        }
        this.events.push({
          minute: this.time,
          clockSeconds: this.currentClockSeconds,
          type: 'turnover',
          teamName: team.name,
          playerId: oppP?.id,
          relatedPlayerId: player.id,
          lane,
          data: {
            via: 'tackle',
            counterAttacking: true,
            lane,
            playerName: oppP?.name,
            defenderName: player.name,
            tacklerName: player.name,
          },
          ...(triggersCounterShot
            ? {}
            : { specialtyContributions: rec.snapshot() }),
        });
        // Immediate counter-attack shot on steal (higher chance for ATT high-press steal)
        if (triggersCounterShot) {
          const counterShooter =
            roleGroup === 'ATT'
              ? tacticalPlayer
              : this.selectShooter(team, { phase: 'counter' });
          runProactiveShot(
            counterShooter,
            counterShooter === tacticalPlayer ? null : tacticalPlayer,
            ShotType.NORMAL,
            AttackType.THROUGH_PASS,
            scenarioCode,
            1 + 0.08 * tierScale,
          );
        }
        return true;
      }

      case 'PHYSICAL_BEAST': {
        if (roleGroup === 'DEF' || roleGroup === 'GK') {
          const oppAtt = this.selectShooter(opponent, { phase: 'normal' });
          const oppP = oppAtt?.player as Player | undefined;
          this.teamCounters[side].tackles++;
          rec.record(
            player,
            'physical_dominance',
            roleGroup === 'GK' ? 'gk' : 'defender',
            true,
            1.0,
            {
              kind: 'signature',
              scenarioCode: 'PHYSICAL_DOMINANCE',
              partnerPlayerId: oppP?.id,
            },
          );
          this.events.push({
            minute: this.time,
            clockSeconds: this.currentClockSeconds,
            type: 'turnover',
            teamName: team.name,
            playerId: oppP?.id,
            relatedPlayerId: player.id,
            lane,
            data: {
              via: 'physical',
              lane,
              playerName: oppP?.name,
              defenderName: player.name,
              tacklerName: player.name,
            },
            specialtyContributions: rec.snapshot(),
          });
          return true;
        }
        runProactiveShot(
          tacticalPlayer,
          this.selectAssist(team, tacticalPlayer, 'OTHER'),
          ShotType.NORMAL,
          AttackType.DRIBBLE,
          'BULLDOZER_RUN',
          1 + (this.time >= 70 ? 0.14 : 0.08) * tierScale,
        );
        return true;
      }

      case 'POACHER': {
        const counterDef = findCounterSpecialist(
          opponent,
          ['WALL', 'TACKLER'],
          oppMirrorLane,
          false,
        );
        if (
          counterDef &&
          Math.random() < 0.25 * getTierTriggerWeight(counterDef.tier)
        ) {
          emitTurnoverCounter(
            counterDef,
            counterDef.code === 'WALL' ? 'LOCKDOWN_STOP' : 'CLEAN_INTERCEPT_COUNTER',
            counterDef.code === 'WALL' ? 'wall_stop' : 'tackle',
            false,
          );
          return true;
        }
        runProactiveShot(
          tacticalPlayer,
          this.selectAssist(team, tacticalPlayer, 'OTHER'),
          ShotType.NORMAL,
          AttackType.SHORT_PASS,
          'FOX_IN_THE_BOX',
          1 + 0.08 * tierScale,
        );
        return true;
      }

      case 'WALL': {
        const oppAtt = this.selectShooter(opponent, { phase: 'normal' });
        const oppP = oppAtt?.player as Player | undefined;
        this.teamCounters[side].tackles++;
        rec.record(player, 'lockdown_stop', 'defender', true, 1.0, {
          kind: 'signature',
          scenarioCode: 'LOCKDOWN_STOP',
          partnerPlayerId: oppP?.id,
        });
        this.events.push({
          minute: this.time,
          clockSeconds: this.currentClockSeconds,
          type: 'turnover',
          teamName: team.name,
          playerId: oppP?.id,
          relatedPlayerId: player.id,
          lane,
          data: {
            via: 'wall_stop',
            lane,
            playerName: oppP?.name,
            defenderName: player.name,
            tacklerName: player.name,
          },
          specialtyContributions: rec.snapshot(),
        });
        return true;
      }

      case 'COMPOSED': {
        runProactiveShot(
          tacticalPlayer,
          this.selectAssist(team, tacticalPlayer, 'OTHER'),
          ShotType.NORMAL,
          AttackType.SHORT_PASS,
          'CLUTCH_POISE_PLAY',
          1 + 0.12 * tierScale,
        );
        return true;
      }

      default:
        return false;
    }
  }

  /**
   * Track C: Execute a negative specialty event (adverse weather, low fitness,
   * or tactical pressure). Net EV remains strictly positive across all specialties.
   */
  private executeNegativeSpecialtyEvent(): boolean {
    const picked = pickNegativeCandidate({
      homeTeam: this.homeTeam,
      awayTeam: this.awayTeam,
      minute: this.time,
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      weather: this.weather,
      homeTactic: this.homeTactics.teamTactic,
      awayTactic: this.awayTactics.teamTactic,
      homeDefLine: this.homeTactics.defensiveLine,
      awayDefLine: this.awayTactics.defensiveLine,
      budget: this.specialtyBudget,
    });
    if (!picked) return false;

    const { team, opponent, side, tacticalPlayer, player, code, roleGroup, slotLane } =
      picked;
    this.specialtyBudget.recordNegativeTrigger(player.id);

    const lane: Lane = slotLane === 'any' ? 'center' : slotLane;
    const oppSide = this.sideOf(opponent);
    const rec = new SpecialtyAttributionRecorder();

    const scenarioByCode: Record<string, string> = {
      AERIAL_THREAT: 'AERIAL_MISJUDGE',
      SPEEDSTER:
        roleGroup === 'ATT' ? 'OFFSIDE_TRAP_CAUGHT' : 'HEAVY_TOUCH_SLIP',
      PLAYMAKER: 'RISKY_PASS_TURNOVER',
      DRIBBLER: 'OVERDRIBBLE_DISPOSSESSED',
      POACHER: 'GREEDY_OFFSIDE',
      WALL: 'CLUMSY_HANDBALL_OR_FOUL',
      TACKLER: 'RECKLESS_SLIDE_CARD',
      PHYSICAL_BEAST: 'BULLY_FOUL_CHARGE',
      COMPOSED: 'OVER_NONCHALANT_MISTAKE',
    };
    const scenarioCode = scenarioByCode[code] ?? 'SPECIALTY_MISTAKE';

    // Card-risk negative events (TACKLER reckless slide)
    if (code === 'TACKLER') {
      const prevYellows = tacticalPlayer.yellowCards || 0;
      tacticalPlayer.yellowCards = prevYellows + 1;
      const isSecondYellow = prevYellows >= 1;
      if (isSecondYellow) {
        team.sendOffPlayer(player.id);
        tacticalPlayer.isSentOff = true;
        this.halfStats.redCards += 1;
      } else {
        this.halfStats.yellowCards += 1;
      }
      if (side === 'home') this.matchStats.foulStats.home += 1;
      else this.matchStats.foulStats.away += 1;
      this.halfStats.fouls += 1;

      rec.record(player, scenarioCode.toLowerCase(), 'fouler', true, 1.0, {
        kind: 'negative',
        scenarioCode,
        isNegative: true,
      });
      this.events.push({
        minute: this.time,
        clockSeconds: this.currentClockSeconds,
        type: isSecondYellow ? 'red_card' : 'yellow_card',
        teamName: team.name,
        playerId: player.id,
        lane,
        data: {
          playerName: player.name,
          lane,
          negativeSpecialty: true,
        },
        specialtyContributions: rec.snapshot(),
      });
      if (isSecondYellow) {
        team.updateSnapshot(this.time, this.getTacticsForTeam(team).pitchWidth);
        this.generateSnapshotEvent(this.time);
      }
      if (lane !== 'center' && Math.random() < 0.25) {
        this.resolveDirectFreeKick(opponent, team);
      }
      return true;
    }

    // Foul-type negative events (PHYSICAL_BEAST / WALL)
    if (code === 'PHYSICAL_BEAST' || code === 'WALL') {
      if (side === 'home') this.matchStats.foulStats.home += 1;
      else this.matchStats.foulStats.away += 1;
      this.halfStats.fouls += 1;

      rec.record(player, scenarioCode.toLowerCase(), 'fouler', true, 1.0, {
        kind: 'negative',
        scenarioCode,
        isNegative: true,
      });
      this.events.push({
        minute: this.time,
        clockSeconds: this.currentClockSeconds,
        type: 'foul',
        teamName: team.name,
        playerId: player.id,
        lane,
        data: {
          playerName: player.name,
          lane,
          negativeSpecialty: true,
        },
        specialtyContributions: rec.snapshot(),
      });
      return true;
    }

    // Turnover-type negative events (DRIBBLER, PLAYMAKER, SPEEDSTER, POACHER, AERIAL_THREAT, COMPOSED)
    const interceptor = this.pickPlayerBySlotWeight(
      opponent,
      PUSH_DEFENDER_WEIGHT[MatchEngine.mirrorLane(lane)],
    );
    const interceptorP = interceptor?.player as Player | undefined;
    this.teamCounters[oppSide].interceptions++;
    rec.record(player, scenarioCode.toLowerCase(), 'attacker', true, 1.0, {
      kind: 'negative',
      scenarioCode,
      isNegative: true,
      partnerPlayerId: interceptorP?.id,
    });
    this.events.push({
      minute: this.time,
      clockSeconds: this.currentClockSeconds,
      type: 'turnover',
      teamName: opponent.name,
      playerId: player.id,
      relatedPlayerId: interceptorP?.id,
      lane,
      data: {
        via: 'negative_specialty',
        lane,
        playerName: player.name,
        defenderName: interceptorP?.name ?? null,
        tacklerName: interceptorP?.name ?? null,
        negativeSpecialty: true,
      },
      specialtyContributions: rec.snapshot(),
    });
    this.freshPossession = true;
    return true;
  }

  // ==================== SPECIALTY ATTRIBUTION (RFC 0003 + v3) ====================

  private resolveSpecialtyAttribution(
    recorder: SpecialtyAttributionRecorder | undefined,
    eventType: string,
    _shot: { shooter: TacticalPlayer | null } | null,
  ): { specialtyContributions?: SpecialtyContribution[] } {
    if (!recorder) return {};
    const raw = recorder.snapshot();
    if (!raw) return {};

    // Preserve explicit primary already chosen by v3 combo/counter/override/negative paths
    if (raw.some((c) => c.isPrimary)) {
      return { specialtyContributions: raw };
    }

    let primaryRole: 'shooter' | 'gk' | null = null;
    if (eventType === 'goal') primaryRole = 'shooter';
    else if (eventType === 'save') primaryRole = 'gk';
    if (primaryRole === null) {
      return { specialtyContributions: raw };
    }

    const firstPrimaryIdx = raw.findIndex((c) => c.role === primaryRole);
    const promoted: SpecialtyContribution[] = raw.map((c, i) => {
      if (c.role !== primaryRole) return c;
      return { ...c, isPrimary: i === firstPrimaryIdx };
    });
    promoted.sort((a, b) => {
      if (a.isPrimary && !b.isPrimary) return -1;
      if (!a.isPrimary && b.isPrimary) return 1;
      return 0;
    });
    return { specialtyContributions: promoted };
  }

  // ==================== SET PIECE STATS ====================

  private setPieceStats: Map<
    string,
    {
      corners: number;
      freeKicks: number;
      indirectFreeKicks: number;
      penalties: number;
    }
  > = new Map();

  private updateSetPieceStats(
    teamId: string,
    type: 'corner' | 'direct_fk' | 'indirect_fk' | 'penalty',
  ): void {
    const stats = this.setPieceStats.get(teamId) || {
      corners: 0,
      freeKicks: 0,
      indirectFreeKicks: 0,
      penalties: 0,
    };
    switch (type) {
      case 'corner':
        stats.corners++;
        break;
      case 'direct_fk':
        stats.freeKicks++;
        break;
      case 'indirect_fk':
        stats.indirectFreeKicks++;
        break;
      case 'penalty':
        stats.penalties++;
        break;
    }
    this.setPieceStats.set(teamId, stats);
  }

  getSetPieceStats(): Map<
    string,
    {
      corners: number;
      freeKicks: number;
      indirectFreeKicks: number;
      penalties: number;
    }
  > {
    return this.setPieceStats;
  }
}

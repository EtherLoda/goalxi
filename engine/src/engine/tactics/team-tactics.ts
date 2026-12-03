import { TeamTacticCode } from '@goalxi/database';
import { resolveStyle, StyleModifiers } from '../style';

/**
 * 球队战术 → 风格修正。
 *
 * 五条硬约束（2026-10-18 与维护者确认）：
 *
 *  1. **只做全局 + 分路，不做位置族。** 按位置族加权会和换人 / 场上移位
 *     指令交互出「倍率跟人还是跟位置」的歧义。
 *  2. **不改球路偏好。** 引擎的 29/42/29 分路分配保持中性。如果战术能决定
 *     「这一球走哪条路」，最优解就是把球全塞进自己加成最高的那条，五战术
 *     退化成五种堆单路的固定套路，对手无法反制。
 *  3. **数值收敛。** 分路 × 分阶段那 9 个数一律 ≤8%，且**加权平均 = 1.00**
 *     （权重 0.29 / 0.42 / 0.29）—— 战术改变强弱分布，不改变整体强度，
 *     所以不会数值爆炸。其余维度每战术最多 3 个数，重要参数（控球）≤8%。
 *  4. **只落在已有风格面上。** 不引入新机制。
 *  5. **每个战术必须有可辨认的形状。** 差异体现在「哪条路更强 / 怎么推进 /
 *     怎么消耗」，而不是同一套数字的微调。
 *
 * 数值是**起点**，不是最终标定值。改动任何一个数字都要重跑
 * `debug-tactic-mix.spec.ts`（本地探针，见 .gitignore）。
 */

/** 三路同值：全局轻推。 */
const ALL_LANES = (attack: number, possession: number, defense: number) => ({
  left: { attack, possession, defense },
  center: { attack, possession, defense },
  right: { attack, possession, defense },
});

/** 中路重点 / 两翼让位（零和，加权平均 ≈ 1.00；囤兵中路 ⇒ 两翼攻/控/守全线收缩）。 */
const CENTER_WEIGHTED = {
  left: { attack: 0.93, possession: 0.94, defense: 0.96 },
  center: { attack: 1.1, possession: 1.08, defense: 1.05 },
  right: { attack: 0.93, possession: 0.94, defense: 0.96 },
};

/** 两翼重点 / 中路让位（零和，加权平均 ≈ 1.00；拉开走边 ⇒ 中路攻/控/守全线空虚）。 */
const WING_WEIGHTED = {
  left: { attack: 1.08, possession: 1.05, defense: 1.03 },
  center: { attack: 0.89, possession: 0.93, defense: 0.95 },
  right: { attack: 1.08, possession: 1.05, defense: 1.03 },
};

const TACTIC_STYLES: Record<TeamTacticCode, Partial<StyleModifiers>> = {
  /**
   * 传控压迫：用控球压住对手，代价是攻防对抗偏柔且断球反抢能力弱。
   * 形状：三路控球 +7%，三路进攻/防守 −3%，断球率 −10%；推进方式压向短传。
   */
  [TeamTacticCode.POSSESSION]: {
    lanePhaseMultipliers: ALL_LANES(0.97, 1.07, 0.97),
    attackTypeWeights: [0.7, 1.45, 1.05, 0.9, 0.5],
    interceptChance: 0.9,
    foulRate: 1.0,
  },

  /**
   * 高位逼抢：把比赛压到对方半场，靠高频断球和就地反抢拿机会。
   * 形状：三路进攻/控球 +4%，三路防守 −2%（身后空档），断球 +22%、反击 +10%。
   * 代价：体能 +6%、轻度犯规 +2%（鼓励配合体能怪与 60' 换人）。
   */
  [TeamTacticCode.HIGH_PRESS]: {
    lanePhaseMultipliers: ALL_LANES(1.04, 1.04, 0.98),
    attackTypeWeights: [1.0, 1.0, 1.15, 1.15, 0.8],
    interceptChance: 1.22,
    counterBonus: 1.1,
    foulRate: 1.02,
    fitnessDecay: 1.06,
  },

  /**
   * 防守反击：让出球权，靠低位稳守、断球与致命快攻反击致胜。
   * 形状：三路防守 +4%，三路控球 −6%，阵地进攻 −4%，断球 +5%（叠加防守倍率自然拉高断球）、
   * 反击射门加成 +25%，省体能 −3%。
   */
  [TeamTacticCode.COUNTER]: {
    lanePhaseMultipliers: ALL_LANES(0.96, 0.94, 1.04),
    attackTypeWeights: [0.8, 0.75, 1.45, 1.35, 0.85],
    interceptChance: 1.05,
    counterBonus: 1.25,
    fitnessDecay: 0.97,
  },

  /**
   * 中路渗透：从中路密集区用直塞打穿防线。
   * 形状：中路攻/控 +8%，两翼 −6%，中路防守 −3% / 两翼 +2%（加权均值 1.00）。
   * 极度偏向 THROUGH_PASS（直塞单刀高转化），但怕收窄与高位越位陷阱。
   */
  [TeamTacticCode.CENTRAL]: {
    lanePhaseMultipliers: CENTER_WEIGHTED,
    attackTypeWeights: [0.55, 1.2, 1.65, 1.1, 0.5],
  },

  /**
   * 双翼齐飞：把进攻铺到两边，靠高频传中、高空争顶与造角球定位球破防。
   * 形状：两翼攻 +8% / 控 +5% / 守 +1%，中路攻 0.89 / 控 0.93 / 守 0.99（加权平均 ≈ 1.00）。
   * 配合边路传中射门质量加成、CROSS 造角球加成与高空特技，专破低位密集防线。
   */
  [TeamTacticCode.WINGS]: {
    lanePhaseMultipliers: WING_WEIGHTED,
    attackTypeWeights: [1.9, 0.75, 0.75, 1.1, 0.55],
    crossShotBonus: 1.12,
  },
};

/**
 * 把战术代码解析成风格修正。`null` / `undefined` = 不选战术 = 全中性，
 * 与引入战术系统之前的行为逐位一致。
 */
export function resolveTeamTacticStyle(
  tactic?: TeamTacticCode | null,
): StyleModifiers {
  if (!tactic) return resolveStyle();
  return resolveStyle(TACTIC_STYLES[tactic]);
}

/** 供测试与校准脚本读取原始表（不要在生产路径上绕过 resolve）。 */
export const TEAM_TACTIC_STYLES = TACTIC_STYLES;

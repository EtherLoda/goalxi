/**
 * 对抗概率核心公式（sinh 光滑凸 Logit）
 *
 * 设计目标（业务直觉）：
 *   1. 小差距温和且有感知：r = 1 处导数严格 > 0（消除幂次死区），小幅优势即可体现但仍保留悬念
 *   2. 大差距加速拉开：通过 sinh(s · ln r) / s 实现光滑凸性放大，2 倍实力差约 80% 胜率
 *   3. 参数正交、绝不交叉：baseline 控制对等点，sensitivity 控制 r=1 斜率，convexity 控制大差距加速；
 *      同族事件共享 (sensitivity, convexity) 时全域严格保序，不会因基线不同而反向或交叉
 *
 * 数学形式：
 *   log_r = ln(max(valA, 1e-3) / max(valB, 1e-3))
 *   v     = convexity < 1e-6 ? log_r : sinh(clamp(convexity · log_r, -30, 30)) / convexity
 *   z     = logit(baseline) + sensitivity · v
 *   P     = sigmoid(z) = 1 / (1 + exp(-z))
 *
 * 性质：
 *   - 对称：baseline = 0.5 时 P(valA, valB) + P(valB, valA) = 1
 *   - 单调：sensitivity > 0、convexity >= 0 时 valA 越大 P 越大
 *   - 对等：P(x, x) = baseline
 *   - 退化：convexity = 0 退化为标准 Bradley-Terry / 线性 log-ratio
 */

export interface DuelOptions {
  /** 对等点 (valA === valB) 的基线概率，范围 (0, 1)。默认 0.5 */
  baseline?: number;
  /** r = 1 处的对数赔率斜率（小差距敏感度），必须 > 0。默认 1.48（配合 convexity=2.0 时 P(2.0) ≈ 0.80） */
  sensitivity?: number;
  /** 大差距凸性加速强度，>= 0；0 退化为标准 Bradley-Terry / 线性 log-ratio。默认 2.0 */
  convexity?: number;
}

const DEFAULT_BASELINE = 0.5;
const DEFAULT_SENSITIVITY = 1.48;
const DEFAULT_CONVEXITY = 2.0;
const SINH_ARG_CLAMP = 30;

/**
 * Per-baseline logit cache (`Math.log(b / (1 - b))`).
 * Short-circuits `baseline === 0.5` to `0` and bounds the cache to the small fixed set of engine baselines.
 */
const baselineShiftCache = new Map<number, number>();

function getBaselineShift(baseline: number): number {
  if (baseline === 0.5) return 0;
  let shift = baselineShiftCache.get(baseline);
  if (shift === undefined) {
    shift = Math.log(baseline / (1 - baseline));
    baselineShiftCache.set(baseline, shift);
  }
  return shift;
}

/**
 * 计算 A 在对抗中胜出的概率。
 *
 * 默认参数（baseline=0.5, sensitivity=1.48, convexity=2.0）下：
 *   - P(1.00) = 0.500
 *   - P(1.10) ≈ 0.535
 *   - P(1.15) ≈ 0.552
 *   - P(1.30) ≈ 0.600
 *   - P(1.50) ≈ 0.661
 *   - P(2.00) ≈ 0.800
 *   - P(2.50) ≈ 0.905
 *   - P(3.00) ≈ 0.964
 */
export function duelProbability(
  valA: number,
  valB: number,
  options: DuelOptions = {},
): number {
  const baseline = options.baseline ?? DEFAULT_BASELINE;
  const sensitivity = options.sensitivity ?? DEFAULT_SENSITIVITY;
  const convexity = options.convexity ?? DEFAULT_CONVEXITY;

  const baselineShift = getBaselineShift(baseline);

  const safeA = Math.max(valA, 1e-3);
  const safeB = Math.max(valB, 1e-3);

  const logR = Math.log(safeA / safeB);
  let v: number;
  if (convexity < 1e-6) {
    v = logR;
  } else {
    const sx = Math.max(
      -SINH_ARG_CLAMP,
      Math.min(SINH_ARG_CLAMP, convexity * logR),
    );
    v = Math.sinh(sx) / convexity;
  }

  const z = baselineShift + sensitivity * v;
  return 1 / (1 + Math.exp(-z));
}

/**
 * 根据 duelProbability 决定布尔结果。封装 RNG 便于测试时注入确定性随机源。
 *
 * @example
 *   const ok = resolveDuel(attacker.strength, defender.strength, { sensitivity: 1.48, convexity: 2.0 });
 */
export function resolveDuel(
  valA: number,
  valB: number,
  options: DuelOptions = {},
  rng: () => number = Math.random,
): boolean {
  return rng() < duelProbability(valA, valB, options);
}

import { duelProbability, resolveDuel } from './duel';

/**
 * duel 模块测试（方案 C：sinh 光滑凸 Logit）
 *
 * 覆盖核心数学性质：
 *   A. 单调性
 *   B. 对称性
 *   C. 对等点
 *   D. 2 倍实力参考点（P(2.0) ≈ 0.80）
 *   E. 凸性 + 消除 r=1 死区
 *   F. 各测试点的具体概率值
 *   G. 边界（含极大比值无 Infinity/NaN）
 *   H. convexity 与 sensitivity 旋钮
 *   I. baseline 平行平移（不交叉）
 */

const RATIOS = [1.1, 1.15, 1.3, 1.5, 2.0, 2.5, 3.0] as const;
const VAL_B = 100;
const valA = (ratio: number) => ratio * VAL_B;

describe('duelProbability', () => {
  describe('A. 单调性', () => {
    it('全部 ratio 点的 P 严格递增', () => {
      const ps = RATIOS.map((r) => duelProbability(valA(r), VAL_B));
      const sorted = [...ps].sort((a, b) => a - b);
      expect(ps).toEqual(sorted);

      for (let i = 1; i < ps.length; i++) {
        expect(ps[i]).toBeGreaterThan(ps[i - 1]);
      }
    });
  });

  describe('B. 对称性', () => {
    it('P(valA, valB) + P(valB, valA) = 1（默认 baseline=0.5）', () => {
      for (const r of RATIOS) {
        const a = duelProbability(valA(r), VAL_B);
        const b = duelProbability(VAL_B, valA(r));
        expect(a + b).toBeCloseTo(1.0, 10);
      }
    });
  });

  describe('C. 对等点', () => {
    it('对等双方 P = 0.5', () => {
      expect(duelProbability(100, 100)).toBeCloseTo(0.5, 10);
      expect(duelProbability(50, 50)).toBeCloseTo(0.5, 10);
      expect(duelProbability(200, 200)).toBeCloseTo(0.5, 10);
    });
  });

  describe('D. 2:1 实力参考点', () => {
    it('默认参数下 ratio = 2.0 时 P ≈ 0.80', () => {
      expect(duelProbability(200, 100)).toBeCloseTo(0.8, 3);
      expect(duelProbability(100, 50)).toBeCloseTo(0.8, 3);
    });
  });

  describe('E. 凸性与消除 r=1 死区', () => {
    it('r=1.15 时已有明确响应（P(1.15) - 0.5 > 0.04），同时保持凸性加速', () => {
      const p10 = duelProbability(100, 100);
      const p115 = duelProbability(valA(1.15), VAL_B);
      const p20 = duelProbability(valA(2.0), VAL_B);
      const p30 = duelProbability(valA(3.0), VAL_B);

      // 无死区：15% 优势至少带来 >4pp 增益
      expect(p115 - p10).toBeGreaterThan(0.04);

      // 凸性：同等对数步长下，大差距区间（1.0→2.0 vs 2.0→3.0 在 logit 空间加速）
      const logit = (p: number) => Math.log(p / (1 - p));
      const dzSmall = logit(p115) - logit(p10); // ln(1.15) ≈ 0.140
      const dzBig = logit(p30) - logit(p20); // ln(1.5) ≈ 0.405
      // 单位 ln(r) 斜率在大差距端显著高于 r=1 附近
      expect(dzBig / Math.log(1.5)).toBeGreaterThan(
        2 * (dzSmall / Math.log(1.15)),
      );
    });
  });

  describe('F. 各测试点的具体概率值（容差 ±0.005）', () => {
    const expected = new Map<number, number>([
      [1.1, 0.5354],
      [1.15, 0.5523],
      [1.3, 0.6004],
      [1.5, 0.6612],
      [2.0, 0.8],
      [2.5, 0.9052],
      [3.0, 0.9642],
    ]);

    for (const [r, exp] of expected) {
      it(`ratio = ${r} → P ≈ ${exp}`, () => {
        expect(duelProbability(valA(r), VAL_B)).toBeCloseTo(exp, 2);
      });
    }
  });

  describe('G. 边界与数值安全', () => {
    it('A 极小 → P ≈ 0', () => {
      const p = duelProbability(1e-3, 100);
      expect(Number.isFinite(p)).toBe(true);
      expect(p).toBeCloseTo(0, 5);
    });

    it('B 极小 → P ≈ 1', () => {
      const p = duelProbability(100, 1e-3);
      expect(Number.isFinite(p)).toBe(true);
      expect(p).toBeCloseTo(1, 5);
    });

    it('极端比值 1e12 vs 1e-3 不产生 Infinity 或 NaN', () => {
      const high = duelProbability(1e12, 1e-3, { convexity: 5 });
      const low = duelProbability(1e-3, 1e12, { convexity: 5 });
      expect(Number.isFinite(high)).toBe(true);
      expect(Number.isFinite(low)).toBe(true);
      expect(high).toBeCloseTo(1, 10);
      expect(low).toBeCloseTo(0, 10);
    });

    it('对等 → P = 0.5', () => {
      expect(duelProbability(100, 100)).toBeCloseTo(0.5, 5);
    });
  });

  describe('H. convexity 与 sensitivity 旋钮', () => {
    it('convexity 越大，大差距 P 越接近 1', () => {
      const pLow = duelProbability(300, 100, { convexity: 0 });
      const pMid = duelProbability(300, 100, { convexity: 2.0 });
      const pHigh = duelProbability(300, 100, { convexity: 2.5 });

      expect(pLow).toBeLessThan(pMid);
      expect(pMid).toBeLessThan(pHigh);
    });

    it('convexity = 0 退化为标准 Bradley-Terry（P(r) = r^γ / (r^γ + 1)）', () => {
      const gamma = 2.0;
      for (const r of [0.5, 1.0, 1.5, 2.0, 3.0]) {
        const expected = Math.pow(r, gamma) / (Math.pow(r, gamma) + 1);
        expect(
          duelProbability(r * 100, 100, { sensitivity: gamma, convexity: 0 }),
        ).toBeCloseTo(expected, 10);
      }
    });

    it('sensitivity 越大，优势方（r > 1）胜率越高', () => {
      for (const r of [1.15, 1.5, 2.5]) {
        const pLow = duelProbability(valA(r), VAL_B, { sensitivity: 0.8 });
        const pMid = duelProbability(valA(r), VAL_B, { sensitivity: 1.5 });
        const pHigh = duelProbability(valA(r), VAL_B, { sensitivity: 2.2 });
        expect(pLow).toBeLessThan(pMid);
        expect(pMid).toBeLessThan(pHigh);
      }
    });
  });

  describe('I. baseline 平行平移（绝不交叉）', () => {
    it('baseline=0.3 时，对等点 P = 0.3', () => {
      expect(duelProbability(100, 100, { baseline: 0.3 })).toBeCloseTo(0.3, 5);
    });

    it('baseline=0.1 时，对等双方 P = 0.1', () => {
      expect(duelProbability(100, 100, { baseline: 0.1 })).toBeCloseTo(0.1, 5);
    });

    it('同族分享 (sensitivity, convexity) 时，高 baseline 在全比值域严格大于低 baseline', () => {
      const curve = { sensitivity: 1.8, convexity: 1.8 };
      for (const r of [0.3, 0.5, 0.8, 1.0, 1.5, 2.0, 2.5, 3.0]) {
        const pHigh = duelProbability(r * 100, 100, { baseline: 0.33, ...curve });
        const pMid = duelProbability(r * 100, 100, { baseline: 0.2, ...curve });
        const pLow = duelProbability(r * 100, 100, { baseline: 0.15, ...curve });
        expect(pHigh).toBeGreaterThan(pMid);
        expect(pMid).toBeGreaterThan(pLow);
      }
    });
  });
});

describe('resolveDuel', () => {
  it('P = 0 → 必败（rng 始终返回 0.99）', () => {
    const alwaysWin = () => 0.99;
    expect(resolveDuel(0.001, 100, {}, alwaysWin)).toBe(false);
  });

  it('P = 1 → 必胜（rng 始终返回 0.01）', () => {
    const alwaysLose = () => 0.01;
    expect(resolveDuel(100, 0.001, {}, alwaysLose)).toBe(true);
  });

  it('注入确定性 rng：已知 P 时结果可预测', () => {
    expect(resolveDuel(200, 100, {}, () => 0.5)).toBe(true);
    expect(resolveDuel(200, 100, {}, () => 0.9)).toBe(false);
  });

  it('使用默认 rng 时，跑 1000 次的频率逼近 P（统计）', () => {
    const N = 1000;
    let wins = 0;
    const realRng = () => Math.random();
    for (let i = 0; i < N; i++) {
      if (resolveDuel(200, 100, {}, realRng)) wins++;
    }
    const freq = wins / N;
    expect(freq).toBeGreaterThan(0.75);
    expect(freq).toBeLessThan(0.85);
  });

  it('对等双方跑 1000 次的胜率应接近 50%', () => {
    const N = 1000;
    let wins = 0;
    for (let i = 0; i < N; i++) {
      if (resolveDuel(100, 100)) wins++;
    }
    const freq = wins / N;
    expect(freq).toBeGreaterThan(0.45);
    expect(freq).toBeLessThan(0.55);
  });
});

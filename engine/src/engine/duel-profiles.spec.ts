import { duelProbability } from './duel';
import {
  CONTEST_DUEL_CURVE,
  DUEL_PROFILES,
  SHOT_DUEL_CURVE,
  SHOT_TYPE_CONFIG,
} from './match.engine';
import { ShotType } from './types/simulation.types';

/**
 * 回归防护（方案 C：sinh 光滑凸 Logit）：
 *   1. 参数合法性：0 < baseline < 1, sensitivity > 0, convexity >= 0（杜绝负斜率）
 *   2. 覆盖全部 12 个对决调用点（7 个 DUEL_PROFILES + 5 种射门）
 *   3. midfield / push 共享统一曲线并在 r = 2.0 时 ≈ 80%
 *   4. 同族绝不交叉：5 种射门、3 种非点球定位球在全比值域严格保序
 *   5. 定位球不设强制边界，依靠平缓曲线在真实比值域自然保持 ~14%–55%
 */
describe('duel profiles — 方案 C 不变量与保序回归', () => {
  interface Profile {
    name: string;
    options: {
      baseline: number;
      sensitivity: number;
      convexity: number;
    };
  }

  const shotProfiles: Profile[] = Object.values(ShotType)
    .filter((value): value is ShotType => typeof value === 'number')
    .map((shotType) => ({
      name: `shot:${ShotType[shotType]}`,
      options: {
        baseline: SHOT_TYPE_CONFIG[shotType].baseline,
        ...SHOT_DUEL_CURVE,
      },
    }));

  const profiles: Profile[] = [
    ...Object.entries(DUEL_PROFILES).map(([name, options]) => ({
      name,
      options: { ...options },
    })),
    ...shotProfiles,
  ];

  it('参数表覆盖了全部 12 个对决调用点（7 个 DUEL_PROFILES + 5 种射门）', () => {
    expect(Object.keys(DUEL_PROFILES).sort()).toEqual([
      'corner',
      'directFreeKick',
      'indirectFreeKick',
      'intercept',
      'midfield',
      'penalty',
      'push',
    ]);
    expect(shotProfiles.map((p) => p.name).sort()).toEqual([
      'shot:HEADER',
      'shot:LONG_SHOT',
      'shot:NORMAL',
      'shot:ONE_ON_ONE',
      'shot:REBOUND',
    ]);
    expect(profiles).toHaveLength(12);
  });

  it('每个参数都满足 0 < baseline < 1, sensitivity > 0, convexity >= 0', () => {
    const invalid = profiles
      .filter(
        ({ options }) =>
          !(
            options.baseline > 0 &&
            options.baseline < 1 &&
            options.sensitivity > 0 &&
            options.convexity >= 0
          ),
      )
      .map(
        ({ name, options }) =>
          `${name}: baseline=${options.baseline} sensitivity=${options.sensitivity} convexity=${options.convexity}`,
      );

    expect(invalid).toEqual([]);
  });

  it('概率随攻方评分严格单调递增', () => {
    const ratios = [0.3, 0.5, 0.7, 0.9, 1.0, 1.1, 1.5, 2.0, 3.0];
    const violations: string[] = [];

    for (const { name, options } of profiles) {
      const probabilities = ratios.map((ratio) =>
        duelProbability(100 * ratio, 100, options),
      );
      for (let i = 1; i < probabilities.length; i += 1) {
        if (!(probabilities[i] > probabilities[i - 1])) {
          violations.push(`${name} @ ratio ${ratios[i]}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('推进/中场/拦截在各自真实比值域中点有明显响应（≥ 3pp）', () => {
    const domains: Record<string, [number, number]> = {
      push: [0.92, 2.7],
      midfield: [0.86, 1.93],
      intercept: [0.9, 2.6],
    };

    const flat: string[] = [];
    for (const [name, [lo, hi]] of Object.entries(domains)) {
      const options = DUEL_PROFILES[name as keyof typeof DUEL_PROFILES];
      const mid = Math.sqrt(lo * hi);
      const pMid = duelProbability(100 * mid, 100, options);
      const edge = pMid - options.baseline;
      if (edge < 0.03) {
        flat.push(
          `${name}: 域中点 r=${mid.toFixed(3)} 处仅 ${(edge * 100).toFixed(1)}pp`,
        );
      }
    }

    expect(flat).toEqual([]);
  });

  it('midfield 与 push 共享同一套参数，且 r=2.0 时命中率 ≈ 80%', () => {
    expect(DUEL_PROFILES.midfield).toEqual(CONTEST_DUEL_CURVE);
    expect(DUEL_PROFILES.push).toEqual(CONTEST_DUEL_CURVE);
    expect(duelProbability(200, 100, DUEL_PROFILES.midfield)).toBeCloseTo(
      0.8,
      2,
    );
    expect(duelProbability(200, 100, DUEL_PROFILES.push)).toBeCloseTo(0.8, 2);
  });

  it('同族绝不交叉：5 种射门在全比值域严格保持 ONE_ON_ONE > REBOUND > HEADER > NORMAL > LONG_SHOT', () => {
    const ratios = [0.3, 0.5, 0.8, 1.0, 1.5, 2.0, 2.5, 3.0];
    const order = [
      ShotType.ONE_ON_ONE,
      ShotType.REBOUND,
      ShotType.HEADER,
      ShotType.NORMAL,
      ShotType.LONG_SHOT,
    ];

    for (const ratio of ratios) {
      const probs = order.map((shotType) =>
        duelProbability(100 * ratio, 100, {
          baseline: SHOT_TYPE_CONFIG[shotType].baseline,
          ...SHOT_DUEL_CURVE,
        }),
      );
      for (let i = 1; i < probs.length; i++) {
        expect(probs[i - 1]).toBeGreaterThan(probs[i]);
      }
    }
  });

  it('同族绝不交叉：定位球在全比值域严格保持 directFreeKick > indirectFreeKick > corner', () => {
    const ratios = [0.3, 0.5, 0.8, 1.0, 1.5, 2.0, 2.5, 3.0];

    for (const ratio of ratios) {
      const direct = duelProbability(
        100 * ratio,
        100,
        DUEL_PROFILES.directFreeKick,
      );
      const indirect = duelProbability(
        100 * ratio,
        100,
        DUEL_PROFILES.indirectFreeKick,
      );
      const corner = duelProbability(100 * ratio, 100, DUEL_PROFILES.corner);
      expect(direct).toBeGreaterThan(indirect);
      expect(indirect).toBeGreaterThan(corner);
    }
  });

  it('定位球常规域自然收敛：r ∈ [0.5, 3.0] 保持在 13%–60% 之间（不设强制边界）', () => {
    const setPieceProfiles = [
      DUEL_PROFILES.corner,
      DUEL_PROFILES.indirectFreeKick,
      DUEL_PROFILES.directFreeKick,
    ];

    for (const profile of setPieceProfiles) {
      for (const ratio of [0.5, 0.8, 1.0, 1.5, 2.0, 2.5, 3.0]) {
        const p = duelProbability(100 * ratio, 100, profile);
        expect(p).toBeGreaterThanOrEqual(0.13);
        expect(p).toBeLessThan(0.6);
      }
      expect(duelProbability(75, 100, profile)).toBeGreaterThanOrEqual(0.17);
    }
  });

  it('对等点命中率精确等于 baseline', () => {
    const mismatches = profiles
      .map(({ name, options }) => {
        const parity = duelProbability(100, 100, options);
        return Math.abs(parity - options.baseline) < 1e-9
          ? null
          : `${name}: parity=${parity} (expect ${options.baseline})`;
      })
      .filter((entry): entry is string => entry !== null);

    expect(mismatches).toEqual([]);
  });

  it('回归：点球手评分越高命中率越高（P(18,18)=0.75, P(36,18)≈0.90）', () => {
    const weak = duelProbability(15, 18, DUEL_PROFILES.penalty);
    const equal = duelProbability(18, 18, DUEL_PROFILES.penalty);
    const strong = duelProbability(22, 18, DUEL_PROFILES.penalty);
    const double = duelProbability(36, 18, DUEL_PROFILES.penalty);

    expect(equal).toBeCloseTo(0.75, 10);
    expect(double).toBeCloseTo(0.9, 3);
    expect(equal).toBeGreaterThan(weak);
    expect(strong).toBeGreaterThan(equal);
  });

  it('回归：1v1 射手评分越高进球率越高', () => {
    const config = SHOT_TYPE_CONFIG[ShotType.ONE_ON_ONE];
    const options = {
      baseline: config.baseline,
      ...SHOT_DUEL_CURVE,
    };

    const equal = duelProbability(100, 100, options);
    const strong = duelProbability(150, 100, options);
    const huge = duelProbability(200, 100, options);

    expect(equal).toBeCloseTo(config.baseline, 10);
    expect(strong).toBeGreaterThan(equal);
    expect(huge).toBeGreaterThan(strong);
  });
});

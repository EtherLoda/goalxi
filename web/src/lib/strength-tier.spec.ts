/**
 * strength-tier.spec.ts — pin the 0–20+ -> 0.2-step quantization,
 * 5-sub-tier (0..4 micro-dots), uncapped >20 labels, and SKILL_TIERS
 * mapping used by `LaneStrengthPreview.tsx`, `LaneBreakdown.tsx`, and
 * `StatsResult.tsx`.
 */
import {
  quantizeLaneStrength,
  laneStrengthTier,
  laneStrengthTierColor,
  LANE_STRENGTH_TIER_COLOR_HEX,
} from "./strength-tier";

describe("quantizeLaneStrength", () => {
  it("floors values cleanly onto the 0.2 grid (.0 / .2 / .4 / .6 / .8), uncapped past 20", () => {
    expect(quantizeLaneStrength(7.0)).toBe(7.0);
    expect(quantizeLaneStrength(7.19)).toBe(7.0);
    expect(quantizeLaneStrength(7.2)).toBe(7.2);
    expect(quantizeLaneStrength(7.23)).toBe(7.2);
    expect(quantizeLaneStrength(7.31)).toBe(7.2);
    expect(quantizeLaneStrength(7.39)).toBe(7.2);
    expect(quantizeLaneStrength(7.4)).toBe(7.4);
    expect(quantizeLaneStrength(7.59)).toBe(7.4);
    expect(quantizeLaneStrength(7.6)).toBe(7.6);
    expect(quantizeLaneStrength(7.79)).toBe(7.6);
    expect(quantizeLaneStrength(7.8)).toBe(7.8);
    expect(quantizeLaneStrength(7.99)).toBe(7.8);
    expect(quantizeLaneStrength(8.0)).toBe(8.0);
    expect(quantizeLaneStrength(20.23)).toBe(20.2);
    expect(quantizeLaneStrength(21.31)).toBe(21.2);
    expect(quantizeLaneStrength(22.58)).toBe(22.4);
  });

  it("handles negative and non-finite inputs safely", () => {
    expect(quantizeLaneStrength(-3)).toBe(0);
    expect(quantizeLaneStrength(NaN)).toBe(0);
    expect(quantizeLaneStrength(Infinity)).toBe(20);
    expect(quantizeLaneStrength(-Infinity)).toBe(0);
  });
});

describe("laneStrengthTier", () => {
  describe("integer values map to subLevel 0", () => {
    const cases: Array<[number, string, string]> = [
      [0, "无", "None"],
      [1, "糟糕", "Terrible"],
      [4, "一般", "Average"],
      [6, "良好", "Good"],
      [7, "稳固", "Solid"],
      [8, "优秀", "Excellent"],
      [10, "杰出", "Outstanding"],
      [12, "顶尖", "Apex"],
      [16, "出类拔萃", "Exceptional"],
      [20, "化境", "Beyond Compare"],
    ];
    for (const [value, zh, en] of cases) {
      it(`value ${value} -> "${zh}" (zh) / "${en}" (en), subLevel=0`, () => {
        const resZh = laneStrengthTier(value, "zh");
        const resEn = laneStrengthTier(value, "en");
        expect(resZh.label).toBe(zh);
        expect(resEn.label).toBe(en);
        expect(resZh.subLevel).toBe(0);
        expect(resZh.quantized).toBe(value);
      });
    }
  });

  describe("five sub-tiers per integer rung (0..4 micro-dots)", () => {
    it.each([
      [7.0, 7.0, 0],
      [7.19, 7.0, 0],
      [7.23, 7.2, 1],
      [7.31, 7.2, 1],
      [7.45, 7.4, 2],
      [7.68, 7.6, 3],
      [7.99, 7.8, 4],
    ] as const)("value %s -> quantized %s, subLevel %s", (val, q, sub) => {
      const zh = laneStrengthTier(val, "zh");
      expect(zh.label).toBe("稳固");
      expect(zh.tierIndex).toBe(7);
      expect(zh.quantized).toBe(q);
      expect(zh.subLevel).toBe(sub);
    });

    it("promotes cleanly at 8.0 to L8 with subLevel 0", () => {
      const res = laneStrengthTier(8.0, "zh");
      expect(res.label).toBe("优秀");
      expect(res.tierIndex).toBe(8);
      expect(res.quantized).toBe(8.0);
      expect(res.subLevel).toBe(0);
    });
  });

  describe("uncapped >20 adaptation", () => {
    it("preserves 20.x sub-levels and adds +N suffix for 21.x / 22.x", () => {
      expect(laneStrengthTier(20.4, "zh")).toEqual({
        label: "化境",
        quantized: 20.4,
        subLevel: 2,
        tierIndex: 20,
      });
      expect(laneStrengthTier(21.23, "zh")).toEqual({
        label: "化境+1",
        quantized: 21.2,
        subLevel: 1,
        tierIndex: 21,
      });
      expect(laneStrengthTier(22.49, "zh")).toEqual({
        label: "化境+2",
        quantized: 22.4,
        subLevel: 2,
        tierIndex: 22,
      });
      expect(laneStrengthTier(22.49, "en")).toEqual({
        label: "Beyond Compare +2",
        quantized: 22.4,
        subLevel: 2,
        tierIndex: 22,
      });
    });

    it("handles negative and non-finite inputs safely", () => {
      expect(laneStrengthTier(-3, "zh")).toMatchObject({ label: "无", quantized: 0, subLevel: 0 });
      expect(laneStrengthTier(NaN, "zh")).toMatchObject({ label: "无", quantized: 0, subLevel: 0 });
      expect(laneStrengthTier(Infinity, "zh")).toMatchObject({ label: "化境", quantized: 20, subLevel: 0 });
    });
  });
});

describe("laneStrengthTierColor", () => {
  it("pins the 4-band ramp including uncapped >20 values", () => {
    const cases: Array<[number, "amber" | "green" | "blue" | "gray"]> = [
      [-1, "gray"],
      [0, "gray"],
      [4, "gray"],
      [7.9, "gray"],
      [8, "blue"],
      [11, "blue"],
      [11.9, "blue"],
      [12, "green"],
      [15.9, "green"],
      [16, "amber"],
      [20, "amber"],
      [22.4, "amber"],
      [NaN, "gray"],
    ];
    for (const [v, expected] of cases) {
      expect(laneStrengthTierColor(v)).toBe(expected);
    }
  });

  it("all 4 color bands have a non-empty hex", () => {
    for (const hex of Object.values(LANE_STRENGTH_TIER_COLOR_HEX)) {
      expect(hex).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });
});

import {
  conditionDots,
  conditionLabel,
  conditionLevel,
  conditionToneClass,
  formDotColorBand,
  formDotScore,
  formTier,
  formToneClass,
  staminaBatteryColorBand,
  staminaBatteryRatio,
  staminaTier,
  staminaToneClass,
} from "./condition-tone";

describe("unified 0-8 condition tiers", () => {
  it("maps 0..8 integers directly to SKILL_TIERS[0..8] labels in zh and en", () => {
    expect(
      [0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => conditionLabel(v, "zh")),
    ).toEqual([
      "无",
      "糟糕",
      "差劲",
      "欠佳",
      "一般",
      "合格",
      "良好",
      "稳固",
      "优秀",
    ]);
    expect(
      [0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => conditionLabel(v, "en")),
    ).toEqual([
      "None",
      "Terrible",
      "Poor",
      "Weak",
      "Average",
      "Passable",
      "Good",
      "Solid",
      "Excellent",
    ]);
  });

  it("rounds decimal squad averages and clamps out-of-range values into 0..8", () => {
    expect(conditionLevel(0)).toBe(0);
    expect(conditionLevel(-2)).toBe(0);
    expect(conditionLevel(4.4)).toBe(4);
    expect(conditionLevel(4.6)).toBe(5);
    expect(conditionLevel(9.9)).toBe(8);
    expect(conditionLevel(NaN)).toBe(4);
  });

  it.each([
    [0, "bad"],
    [1, "bad"],
    [2, "bad"],
    [3, "poor"],
    [4, "steady"],
    [5, "steady"],
    [6, "good"],
    [7, "good"],
    [8, "excellent"],
  ] as const)("level %s maps to tone band %s", (level, expected) => {
    expect(staminaTier(level)).toBe(expected);
    expect(formTier(level)).toBe(expected);
  });

  it("uses five distinct colour classes across 0..8", () => {
    const colours = new Set(
      [0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => conditionToneClass(v)),
    );
    expect(colours.size).toBe(5);
    expect(staminaToneClass(4)).toBe("text-on-surface-variant");
    expect(formToneClass(5)).toBe("text-on-surface-variant");
  });

  it("scales 0..8 levels onto 0..5 compact dots monotonically", () => {
    const dots = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => conditionDots(v));
    expect(dots[0]).toBe(0);
    expect(dots[1]).toBe(1);
    expect(dots[8]).toBe(5);
    for (let i = 1; i < dots.length; i++) {
      expect(dots[i]).toBeGreaterThanOrEqual(dots[i - 1]);
    }
  });

  it("maps 0..8 form values onto 0..4 half-step dots with red/orange/yellow/green bands", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => formDotScore(v))).toEqual([
      0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4,
    ]);
    expect(
      [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map((d) => formDotColorBand(d)),
    ).toEqual([
      "red",
      "red",
      "red",
      "orange",
      "orange",
      "yellow",
      "yellow",
      "green",
      "green",
    ]);
  });

  it("maps 0..8 stamina values onto 0..1 battery ratio and 4-step bands", () => {
    expect(staminaBatteryRatio(0)).toBe(0);
    expect(staminaBatteryRatio(4)).toBe(0.5);
    expect(staminaBatteryRatio(5)).toBe(0.625);
    expect(staminaBatteryRatio(8)).toBe(1);
    expect(staminaBatteryColorBand(2)).toBe("red");
    expect(staminaBatteryColorBand(4)).toBe("orange");
    expect(staminaBatteryColorBand(6)).toBe("yellow");
    expect(staminaBatteryColorBand(7)).toBe("green");
  });
});

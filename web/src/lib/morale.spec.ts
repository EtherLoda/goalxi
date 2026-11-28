import {
  FAN_EXPECTATION_ACCENT,
  MATCH_ATTITUDE_ACCENT,
  MATCH_ATTITUDE_VALUES,
  getMoraleTierInfo,
  type FanExpectationValue,
} from "./morale";

describe("morale frontend helpers", () => {
  it("floors and clamps morale level into 0..10 integer tiers", () => {
    expect(getMoraleTierInfo(0).level).toBe(0);
    expect(getMoraleTierInfo(-2).level).toBe(0);
    expect(getMoraleTierInfo(5.99).level).toBe(5);
    expect(getMoraleTierInfo(10.8).level).toBe(10);
    expect(getMoraleTierInfo(99).level).toBe(10);
    expect(getMoraleTierInfo(null).level).toBe(5);
    expect(getMoraleTierInfo(undefined).level).toBe(5);
  });

  it("provides bilingual labels and style tokens for every integer level 0..10", () => {
    for (let lvl = 0; lvl <= 10; lvl++) {
      const info = getMoraleTierInfo(lvl);
      expect(info.level).toBe(lvl);
      expect(info.label.en.length).toBeGreaterThan(0);
      expect(info.label.zh.length).toBeGreaterThan(0);
      expect(info.textClass).toBeTruthy();
      expect(info.chipClass).toBeTruthy();
      expect(info.barClass).toBeTruthy();
    }
  });

  it("defines accent metadata for all 7 symmetric fan expectation tiers", () => {
    const tiers: FanExpectationValue[] = [
      "heavy_favorites",
      "clear_favorites",
      "slight_favorites",
      "evenly_matched",
      "slight_underdogs",
      "clear_underdogs",
      "heavy_underdogs",
    ];
    for (const tier of tiers) {
      expect(FAN_EXPECTATION_ACCENT[tier].chipClass).toBeTruthy();
      expect(FAN_EXPECTATION_ACCENT[tier].icon).toBeTruthy();
    }
  });

  it("defines accent metadata for all 3 match attitudes", () => {
    expect(MATCH_ATTITUDE_VALUES).toEqual(["relaxed", "normal", "all_out"]);
    for (const attitude of MATCH_ATTITUDE_VALUES) {
      expect(MATCH_ATTITUDE_ACCENT[attitude].chipClass).toBeTruthy();
      expect(MATCH_ATTITUDE_ACCENT[attitude].icon).toBeTruthy();
    }
  });
});

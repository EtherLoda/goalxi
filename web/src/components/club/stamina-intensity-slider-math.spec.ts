import {
  STAMINA_INTENSITY_MAX,
  STAMINA_INTENSITY_MIN,
  clampIntensityValue,
  clientXToIntensity,
  intensityToRatio,
  ratioToIntensity,
  stepIntensityValue,
} from "./stamina-intensity-slider-math";

describe("stamina-intensity-slider-math", () => {
  it("clamps and rounds values to the 10%..100% range", () => {
    expect(clampIntensityValue(0)).toBe(STAMINA_INTENSITY_MIN);
    expect(clampIntensityValue(0.05)).toBe(0.1);
    expect(clampIntensityValue(0.374)).toBe(0.37);
    expect(clampIntensityValue(0.376)).toBe(0.38);
    expect(clampIntensityValue(1.4)).toBe(STAMINA_INTENSITY_MAX);
    expect(clampIntensityValue(Number.NaN)).toBe(STAMINA_INTENSITY_MIN);
  });

  it("maps intensity values to full-scale 0..1 track ratios with the 10% floor preserved", () => {
    expect(intensityToRatio(0.1)).toBeCloseTo(0.1, 6);
    expect(intensityToRatio(0.5)).toBeCloseTo(0.5, 6);
    expect(intensityToRatio(1)).toBe(1);
    expect(intensityToRatio(0)).toBeCloseTo(0.1, 6);
  });

  it("maps pointer coordinates along the full-scale rail and clamps the 0..10% floor", () => {
    expect(clientXToIntensity(100, 100, 200)).toBe(0.1);
    expect(clientXToIntensity(110, 100, 200)).toBe(0.1);
    expect(clientXToIntensity(120, 100, 200)).toBe(0.1);
    expect(clientXToIntensity(200, 100, 200)).toBe(0.5);
    expect(clientXToIntensity(300, 100, 200)).toBe(1);
    expect(clientXToIntensity(40, 100, 200)).toBe(0.1);
    expect(clientXToIntensity(360, 100, 200)).toBe(1);
  });

  it("handles ratio-to-intensity endpoints and stepping cleanly", () => {
    expect(ratioToIntensity(0)).toBe(0.1);
    expect(ratioToIntensity(0.05)).toBe(0.1);
    expect(ratioToIntensity(0.5)).toBe(0.5);
    expect(ratioToIntensity(1)).toBe(1);
    expect(stepIntensityValue(0.1, -0.01)).toBe(0.1);
    expect(stepIntensityValue(0.1, 0.01)).toBe(0.11);
    expect(stepIntensityValue(0.95, 0.1)).toBe(1);
  });
});

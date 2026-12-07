import { resolveLevelChange } from "./LevelChangeTriangles";

describe("resolveLevelChange", () => {
  it("returns up with 1 step for a +1 upgrade", () => {
    expect(resolveLevelChange(4, 5)).toEqual({
      direction: "up",
      steps: 1,
      delta: 1,
    });
  });

  it("returns up with 2 stacked steps for a +2 upgrade", () => {
    expect(resolveLevelChange(4, 6)).toEqual({
      direction: "up",
      steps: 2,
      delta: 2,
    });
  });

  it("returns down with 1 step for a -1 downgrade", () => {
    expect(resolveLevelChange(6, 5)).toEqual({
      direction: "down",
      steps: 1,
      delta: -1,
    });
  });

  it("returns down with 2 stacked steps for a -2 downgrade", () => {
    expect(resolveLevelChange(7, 5)).toEqual({
      direction: "down",
      steps: 2,
      delta: -2,
    });
  });

  it("returns flat with 0 steps when unchanged", () => {
    expect(resolveLevelChange(5, 5)).toEqual({
      direction: "flat",
      steps: 0,
      delta: 0,
    });
  });

  it("caps visual triangle stack at 4 for extreme multi-level jumps", () => {
    expect(resolveLevelChange(1, 8).steps).toBe(4);
    expect(resolveLevelChange(8, 1).steps).toBe(4);
  });
});

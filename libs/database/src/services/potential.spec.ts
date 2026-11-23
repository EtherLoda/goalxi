import {
  calculatePotentialAbility,
  DEFAULT_TIER_DISTRIBUTION,
  PA_MIN,
  PA_MAX,
  derivePotentialLevel,
  potentialLevelFromPA,
  topSkillEntries,
} from "./potential";
import type { PlayerSkills } from "../entities/player.entity";

const perfectOutfield: PlayerSkills = {
  physical: { pace: 20, strength: 20 },
  technical: { finishing: 20, passing: 20, dribbling: 20, defending: 20 },
  mental: { positioning: 20, composure: 20 },
  setPieces: { freeKicks: 20, penalties: 20 },
};

const perfectGoalkeeper: PlayerSkills = {
  physical: { pace: 20, strength: 20 },
  // GKTechnical has THREE keys — `positioning` is deliberately absent;
  // a keeper reads positioning from `mental`.
  technical: { reflexes: 20, handling: 20, aerial: 20 },
  mental: { positioning: 20, composure: 20 },
  setPieces: { freeKlicks: 20, penalties: 20 },
} as unknown as PlayerSkills;

describe("calculatePotentialAbility", () => {
  it("rates a perfect outfielder at the ceiling", () => {
    expect(calculatePotentialAbility(perfectOutfield, false)).toBe(PA_MAX);
  });

  // Regression guard kept from the old formula: keepers must reach 100.
  it("does NOT cap a perfect goalkeeper", () => {
    expect(calculatePotentialAbility(perfectGoalkeeper, true)).toBe(PA_MAX);
  });

  it("returns the floor for missing skills rather than throwing", () => {
    expect(calculatePotentialAbility(null, false)).toBe(PA_MIN);
    expect(calculatePotentialAbility(undefined, true)).toBe(PA_MIN);
  });

  it("clamps to the floor, not zero", () => {
    const zeroed: PlayerSkills = {
      physical: { pace: 0, strength: 0 },
      technical: { finishing: 0, passing: 0, dribbling: 0, defending: 0 },
      mental: { positioning: 0, composure: 0 },
      setPieces: { freeKicks: 0, penalties: 0 },
    };
    expect(calculatePotentialAbility(zeroed, false)).toBe(PA_MIN);
  });

  // The point of the new formula: weak skills no longer drag potential
  // down. A striker with a low defending ceiling is not a low-potential
  // player.
  it("only counts the four strongest skills", () => {
    const striker: PlayerSkills = {
      physical: { pace: 16, strength: 9 },
      technical: { finishing: 18, passing: 8, dribbling: 14, defending: 3 },
      mental: { positioning: 16, composure: 7 },
      setPieces: { freeKicks: 2, penalties: 2 },
    };
    // top 4 = 18, 16, 16, 14 → avg 16 → 80
    expect(calculatePotentialAbility(striker, false)).toBe(80);
  });

  it("ignores set pieces even when they are the highest values", () => {
    const setPieceSpecialist: PlayerSkills = {
      physical: { pace: 10, strength: 10 },
      technical: { finishing: 10, passing: 10, dribbling: 10, defending: 10 },
      mental: { positioning: 10, composure: 10 },
      setPieces: { freeKicks: 20, penalties: 20 },
    };
    expect(calculatePotentialAbility(setPieceSpecialist, false)).toBe(50);
  });

  it("ignores non-numeric values inside a skill group", () => {
    const polluted = {
      ...perfectOutfield,
      technical: {
        ...perfectOutfield.technical,
        __meta: "ignore me" as unknown as number,
      },
    } as unknown as PlayerSkills;
    expect(calculatePotentialAbility(polluted, false)).toBe(PA_MAX);
  });
});

describe("topSkillEntries", () => {
  it("is stable on ties (sorted by key)", () => {
    const flat: PlayerSkills = {
      physical: { pace: 10, strength: 10 },
      technical: { finishing: 10, passing: 10, dribbling: 10, defending: 10 },
      mental: { positioning: 10, composure: 10 },
      setPieces: { freeKicks: 10, penalties: 10 },
    };
    expect(topSkillEntries(flat).map(([k]) => k)).toEqual([
      "composure",
      "defending",
      "dribbling",
      "finishing",
    ]);
  });
});

describe("derivePotentialLevel", () => {
  const withTop = (a: number, b: number, c: number, d: number): PlayerSkills => ({
    physical: { pace: a, strength: 1 },
    technical: { finishing: b, passing: c, dribbling: d, defending: 1 },
    mental: { positioning: 1, composure: 1 },
    setPieces: { freeKicks: 20, penalties: 20 },
  });

  it("floors the top-4 average onto the 0-20 skill scale", () => {
    // 11 + 12 + 12 + 11.8 = 46.8 / 4 = 11.7 → 11
    expect(derivePotentialLevel(withTop(11, 12, 12, 11.8))).toBe(11);
    expect(derivePotentialLevel(withTop(12, 12, 12, 12))).toBe(12);
  });

  it("spans 0..20", () => {
    expect(derivePotentialLevel(perfectOutfield)).toBe(20);
    expect(derivePotentialLevel(perfectGoalkeeper)).toBe(20);
    expect(derivePotentialLevel(null)).toBe(0);
  });

  it("agrees with potentialLevelFromPA on whole-number averages", () => {
    for (let lvl = 1; lvl <= 20; lvl++) {
      const skills = withTop(lvl, lvl, lvl, lvl);
      const pa = calculatePotentialAbility(skills, false);
      expect(potentialLevelFromPA(pa)).toBe(derivePotentialLevel(skills));
    }
  });
});

describe("DEFAULT_TIER_DISTRIBUTION", () => {
  it("sums to 1", () => {
    const total = Object.values(DEFAULT_TIER_DISTRIBUTION).reduce(
      (a, b) => a + b,
      0,
    );
    expect(total).toBeCloseTo(1, 10);
  });

  it("covers every band exactly once", () => {
    expect(Object.keys(DEFAULT_TIER_DISTRIBUTION).sort()).toEqual([
      "ELITE",
      "HIGH_PRO",
      "LEGEND",
      "LOW",
      "REGULAR",
    ]);
  });

  // This literal was copy-pasted into three call sites, which then drifted
  // in every OTHER field of the same object (different `algorithm`,
  // different PA range). Sharing it by reference is what stops that.
  it("is frozen so a caller cannot mutate the shared instance", () => {
    expect(Object.isFrozen(DEFAULT_TIER_DISTRIBUTION)).toBe(true);
  });
});

import {
  calculateFitnessCoachBonus,
  calculateAssignedCoachBonus,
  calculateSpecializedTrainingPoints,
  calculateMatchExposure,
  calculateStaminaGain,
  applySpecializedTraining,
  computeWeeklyTrainingPoints,
  distributeTrainingPoints,
  estimateWeeksToNextSkillLevel,
  getPlayerSkillKeys,
  getSkillLevel,
  setSkillLevel,
} from "./training-calculator";
import {
  getAgeTrainingFactor,
  getSkillTrainingSpeed,
  TRAINING_SETTINGS,
} from "../constants/training.constants";
import { GAME_SETTINGS } from "../constants/game.constants";
import { StaffEntity, StaffLevel, StaffRole } from "../entities/staff.entity";
import { getMaxPlayersForRole } from "../entities/coach-player-assignment.entity";
import { PlayerSkills, TrainingCategory } from "../entities/player.entity";

describe("TrainingCalculator", () => {
  const createStaff = (role: StaffRole, level: number): StaffEntity =>
    ({
      id: 1,
      teamId: 1,
      name: "Test Staff",
      role,
      level: level as StaffLevel,
      salary: 1000,
      contractExpiry: new Date(),
      autoRenew: true,
      isActive: true,
    }) as unknown as StaffEntity;

  describe("calculateFitnessCoachBonus", () => {
    it("should return 1.0 with no staff", () => {
      const bonus = calculateFitnessCoachBonus([]);
      expect(bonus).toBe(1.0);
    });

    it("should include fitness coach bonus", () => {
      const fitnessCoach = createStaff(StaffRole.FITNESS_COACH, 5);
      const bonus = calculateFitnessCoachBonus([fitnessCoach]);
      // 1 + 5 * 0.05 = 1.25
      expect(bonus).toBeCloseTo(1.25, 2);
    });

    it("should ignore non-fitness staff", () => {
      const technicalCoach = createStaff(StaffRole.TECHNICAL_COACH, 5);
      const strengthCoach = createStaff(StaffRole.STRENGTH_COACH, 5);
      const bonus = calculateFitnessCoachBonus([
        technicalCoach,
        strengthCoach,
      ]);
      expect(bonus).toBe(1.0);
    });

    it("should ignore inactive staff", () => {
      const inactiveFitness = createStaff(StaffRole.FITNESS_COACH, 5);
      inactiveFitness.isActive = false;
      const bonus = calculateFitnessCoachBonus([inactiveFitness]);
      expect(bonus).toBe(1.0);
    });
  });

  describe("calculateAssignedCoachBonus", () => {
    it("should include only the assigned coach bonus", () => {
      const strengthCoach = createStaff(StaffRole.STRENGTH_COACH, 5);
      const bonus = calculateAssignedCoachBonus([strengthCoach], 5);
      // 1 + 0.25 (assigned) = 1.25
      expect(bonus).toBe(1.25);
    });

    it("should work with no staff list", () => {
      const bonus = calculateAssignedCoachBonus([], 5);
      // 1 + 0 + 0.25 = 1.25
      expect(bonus).toBe(1.25);
    });
  });

  describe("calculateSpecializedTrainingPoints", () => {
    it("should calculate points with default intensity", () => {
      const age = 23;
      const intensity = 0.1;
      const bonus = 1.5;
      const points = calculateSpecializedTrainingPoints(age, intensity, bonus);

      // Derived from the formula and the constants rather than restated:
      // the previous version asserted a 10..15 band that only held while
      // BASE_WEEKLY_TRAINING was the literal 20, and it rotted silently
      // when the season length changed that constant.
      const expected =
        Math.round(
          (1 - intensity) *
            bonus *
            TRAINING_SETTINGS.BASE_WEEKLY_TRAINING *
            getAgeTrainingFactor(age) *
            100,
        ) / 100;
      expect(points).toBe(expected);
    });

    it("calibrates 17->29 career TP so an all-7 player under Lv5 coach reaches 3x18 + 5x14", () => {
      // Career-arc calibration pin with `cost(L) = L^2 + 20`: 12 seasons
      // (ages 17..28) with Lv5 coach (coachBonus = 1.25), 10-15% stamina
      // intensity, and 100% match exposure yields ~10,083-10,676 TP, matching
      // the ~10,082 TP needed to raise 3 primaries 7->18 and 5 secondaries 7->14.
      const perYear =
        TRAINING_SETTINGS.BASE_WEEKLY_TRAINING *
        GAME_SETTINGS.SEASON_LENGTH_WEEKS;
      expect(perYear).toBe(TRAINING_SETTINGS.BASE_WEEKLY_TRAINING_PER_YEAR);
      expect(TRAINING_SETTINGS.BASE_WEEKLY_TRAINING).toBe(80);

      let careerTp = 0;
      for (let age = 17; age < 29; age++) {
        careerTp +=
          calculateSpecializedTrainingPoints(age + 0.5, 0.1, 1.25, 1.0) *
          GAME_SETTINGS.SEASON_LENGTH_WEEKS;
      }
      expect(careerTp).toBeGreaterThan(10000);
      expect(careerTp).toBeLessThan(11000);
    });

    it("derives the weekly base from the per-year one, not a fixed literal", () => {
      // Hardcoding 30 here would decouple development from
      // SEASON_LENGTH_WEEKS — the exact failure this constant pair exists
      // to prevent.
      expect(TRAINING_SETTINGS.BASE_WEEKLY_TRAINING).toBe(
        TRAINING_SETTINGS.BASE_WEEKLY_TRAINING_PER_YEAR /
          GAME_SETTINGS.SEASON_LENGTH_WEEKS,
      );
    });

    it("should return 0 when intensity is 1.0", () => {
      const points = calculateSpecializedTrainingPoints(23, 1.0, 1.5);
      expect(points).toBe(0);
    });

    it("should return max points when intensity is 0", () => {
      const points = calculateSpecializedTrainingPoints(23, 0, 1.5);
      // Intensity 0 means the full base is earned.
      const fullBase =
        1.5 *
        TRAINING_SETTINGS.BASE_WEEKLY_TRAINING *
        getAgeTrainingFactor(23);
      expect(points).toBeCloseTo(Math.round(fullBase * 100) / 100, 2);
      expect(points).toBeGreaterThan(
        calculateSpecializedTrainingPoints(23, 0.5, 1.5),
      );
    });

    it("should account for age factor - younger players get more", () => {
      const youngPoints = calculateSpecializedTrainingPoints(17, 0.2, 1.5);
      const oldPoints = calculateSpecializedTrainingPoints(35, 0.2, 1.5);
      expect(youngPoints).toBeGreaterThan(oldPoints);
    });
  });

  describe("calculateStaminaGain", () => {
    it("should delegate to continuous age-aware stamina training effect", () => {
      const gainPeak = calculateStaminaGain(0.18, 1.0, 22);
      // At peak age 22, 18% intensity -> target 8.0, gain = 0.32 * 8.0 = 2.56
      expect(gainPeak).toBeCloseTo(2.56, 4);
      // Default age parameter uses peak age 22
      expect(calculateStaminaGain(0.18, 1.0)).toBeCloseTo(gainPeak, 6);
      // Older player gets lower gain under same intensity
      expect(calculateStaminaGain(0.18, 1.0, 32)).toBeLessThan(gainPeak);
    });

    it("should return 0 when intensity is 0", () => {
      const gain = calculateStaminaGain(0, 1.5);
      expect(gain).toBe(0);
    });
  });

  describe("getPlayerSkillKeys", () => {
    it("should return GK skills for goalkeeper", () => {
      const keys = getPlayerSkillKeys(true);
      expect(keys).toContain("reflexes");
      expect(keys).toContain("handling");
      expect(keys).toContain("aerial");
      expect(keys).not.toContain("finishing");
    });

    it("should return outfield skills for non-goalkeeper", () => {
      const keys = getPlayerSkillKeys(false);
      expect(keys).toContain("finishing");
      expect(keys).toContain("passing");
      expect(keys).toContain("dribbling");
      expect(keys).not.toContain("reflexes");
    });
  });

  describe("getSkillLevel", () => {
    it("should return skill level from player skills", () => {
      const skills: PlayerSkills = {
        physical: { pace: 15, strength: 12 },
        technical: { finishing: 10, passing: 8, dribbling: 9, defending: 7 },
        mental: { positioning: 11, composure: 13 },
        setPieces: { freeKicks: 5, penalties: 6 },
      };

      expect(getSkillLevel(skills, "pace")).toBe(15);
      expect(getSkillLevel(skills, "finishing")).toBe(10);
    });

    it("should return 0 for non-existent skill", () => {
      const skills: PlayerSkills = {
        physical: { pace: 15, strength: 12 },
        technical: { finishing: 10, passing: 8, dribbling: 9, defending: 7 },
        mental: { positioning: 11, composure: 13 },
        setPieces: { freeKicks: 5, penalties: 6 },
      };

      expect(getSkillLevel(skills, "unknown")).toBe(0);
    });
  });

  describe("setSkillLevel", () => {
    it("should set skill level", () => {
      const skills: PlayerSkills = {
        physical: { pace: 15, strength: 12 },
        technical: { finishing: 10, passing: 8, dribbling: 9, defending: 7 },
        mental: { positioning: 11, composure: 13 },
        setPieces: { freeKicks: 5, penalties: 6 },
      };

      setSkillLevel(skills, "pace", 20);
      expect(skills.physical.pace).toBe(20);
    });
  });

  describe("distributeTrainingPoints", () => {
    const makeCurrentSkills = (): PlayerSkills => ({
      physical: { pace: 10, strength: 10 },
      technical: { finishing: 10, passing: 10, dribbling: 10, defending: 10 },
      mental: { positioning: 10, composure: 10 },
      setPieces: { freeKicks: 10, penalties: 10 },
    });

    const basePotentialSkills: PlayerSkills = {
      physical: { pace: 17, strength: 17 },
      technical: { finishing: 17, passing: 17, dribbling: 17, defending: 17 },
      mental: { positioning: 17, composure: 17 },
      setPieces: { freeKicks: 17, penalties: 17 },
    };

    it("should return empty when all skills at potential", () => {
      const atPotentialSkills: PlayerSkills = {
        physical: { pace: 17, strength: 17 },
        technical: { finishing: 17, passing: 17, dribbling: 17, defending: 17 },
        mental: { positioning: 17, composure: 17 },
        setPieces: { freeKicks: 17, penalties: 17 },
      };

      const result = distributeTrainingPoints(
        atPotentialSkills,
        basePotentialSkills,
        1000,
        false,
      );
      expect(result.gains).toHaveLength(0);
      expect(result.totalSpent).toBe(0);
    });

    it("should train one random skill when trainingSkill not specified", () => {
      const result = distributeTrainingPoints(
        makeCurrentSkills(),
        basePotentialSkills,
        100,
        false,
      );

      expect(result.gains).toHaveLength(1);
      expect(result.gains[0].levels).toBeGreaterThanOrEqual(0);
      expect(result.totalSpent).toBeCloseTo(100, 1);
    });

    it("should train specified skill when trainingSkill is provided", () => {
      const result = distributeTrainingPoints(
        makeCurrentSkills(),
        basePotentialSkills,
        1000,
        false,
        "finishing",
      );

      expect(result.gains).toHaveLength(1);
      expect(result.gains[0].skill).toBe("finishing");
    });

    it("should restrict a strength coach to pace/strength", () => {
      const result = distributeTrainingPoints(
        makeCurrentSkills(),
        basePotentialSkills,
        1000,
        false,
        "finishing",
        ["pace", "strength"],
      );

      expect(result.gains).toHaveLength(1);
      expect(["pace", "strength"]).toContain(result.gains[0].skill);
    });

    it("should restrict a technical coach to technical skills", () => {
      const result = distributeTrainingPoints(
        makeCurrentSkills(),
        basePotentialSkills,
        1000,
        false,
        "pace",
        ["finishing", "passing", "dribbling", "defending"],
      );

      expect(result.gains).toHaveLength(1);
      expect([
        "finishing",
        "passing",
        "dribbling",
        "defending",
      ]).toContain(result.gains[0].skill);
    });

    it("spills leftover training points to another eligible skill when primary hits potential", () => {
      const current: PlayerSkills = {
        physical: { pace: 16.95, strength: 10 },
        technical: { finishing: 10, passing: 10, dribbling: 10, defending: 10 },
        mental: { positioning: 10, composure: 10 },
        setPieces: { freeKicks: 10, penalties: 10 },
      };
      const potential: PlayerSkills = {
        physical: { pace: 17, strength: 17 },
        technical: { finishing: 17, passing: 17, dribbling: 17, defending: 17 },
        mental: { positioning: 17, composure: 17 },
        setPieces: { freeKicks: 17, penalties: 17 },
      };

      const result = distributeTrainingPoints(
        current,
        potential,
        100,
        false,
        "pace",
        ["pace", "strength"],
      );

      expect(current.physical.pace).toBe(17);
      expect(current.physical.strength).toBeGreaterThan(10);
      expect(result.gains.map((g) => g.skill)).toEqual(["pace", "strength"]);
      expect(result.totalSpent).toBeCloseTo(100, 1);
    });

    it("does not grant a zero-cost level jump at .9996 fractional skill", () => {
      const current: PlayerSkills = {
        physical: { pace: 10.9996, strength: 10 },
        technical: { finishing: 10, passing: 10, dribbling: 10, defending: 10 },
        mental: { positioning: 10, composure: 10 },
        setPieces: { freeKicks: 10, penalties: 10 },
      };
      const potential: PlayerSkills = {
        physical: { pace: 17, strength: 17 },
        technical: { finishing: 17, passing: 17, dribbling: 17, defending: 17 },
        mental: { positioning: 17, composure: 17 },
        setPieces: { freeKicks: 17, penalties: 17 },
      };

      const result = distributeTrainingPoints(
        current,
        potential,
        0.01, // far smaller than 0.0004 * (120 / 0.9) ≈ 0.0533
        false,
        "pace",
        ["pace"],
      );

      expect(current.physical.pace).toBeLessThan(11);
      expect(result.gains[0].levels).toBe(0);
    });
  });

  describe("applySpecializedTraining", () => {
    const staffList = [createStaff(StaffRole.TECHNICAL_COACH, 5)];

    it("should return 0 weeklyPoints for no assigned coach", () => {
      const result = applySpecializedTraining(
        1,
        20,
        {
          physical: { pace: 10, strength: 10 },
          technical: {
            finishing: 10,
            passing: 10,
            dribbling: 10,
            defending: 10,
          },
          mental: { positioning: 10, composure: 10 },
          setPieces: { freeKicks: 10, penalties: 10 },
        },
        {
          physical: { pace: 17, strength: 17 },
          technical: {
            finishing: 17,
            passing: 17,
            dribbling: 17,
            defending: 17,
          },
          mental: { positioning: 17, composure: 17 },
          setPieces: { freeKicks: 17, penalties: 17 },
        },
        false,
        0.2,
        1.5,
        1,
      );

      expect(result.weeklyPoints).toBeGreaterThan(0);
    });

    it("should apply training for specified weeks", () => {
      const result = applySpecializedTraining(
        1,
        17,
        {
          physical: { pace: 10, strength: 10 },
          technical: {
            finishing: 10,
            passing: 10,
            dribbling: 10,
            defending: 10,
          },
          mental: { positioning: 10, composure: 10 },
          setPieces: { freeKicks: 10, penalties: 10 },
        },
        {
          physical: { pace: 17, strength: 17 },
          technical: {
            finishing: 17,
            passing: 17,
            dribbling: 17,
            defending: 17,
          },
          mental: { positioning: 17, composure: 17 },
          setPieces: { freeKicks: 17, penalties: 17 },
        },
        false,
        0.2,
        1.5,
        4, // 4 weeks
      );

      expect(result.weeklyPoints).toBeGreaterThan(0);
      expect(result.totalPointsSpent).toBeGreaterThan(0);
    });
  });

  // The historical `applyYouthCoachCategoryTraining` describe block
  // was removed together with the YOUTH_COACH staff role. The senior
  // training path is fully covered by the
  // `applySpecializedTraining` / `distributeTrainingPoints` blocks
  // above.

  describe("computeWeeklyTrainingPoints", () => {
    // Shared helper used by BOTH the API preview and the settlement
    // worker. The whole point is they call this exact function so
    // the number shown to the manager can never disagree with the
    // number actually applied to the player.

    it("returns 0 for an empty assignment list", () => {
      expect(computeWeeklyTrainingPoints(20, 0.2, [])).toBe(0);
    });

    it("sums the per-assignment weekly points", () => {
      // Legacy rows may still carry more than one assignment for a
      // player from before the one-coach rule. The helper keeps
      // summing so those rows remain readable.
      const oneCoach = computeWeeklyTrainingPoints(20, 0.2, [
        { level: 3, trainedSkill: "pace" },
      ]);
      const twoCoaches = computeWeeklyTrainingPoints(20, 0.2, [
        { level: 3, trainedSkill: "pace" },
        { level: 4, trainedSkill: "passing" },
      ]);
      expect(twoCoaches).toBeGreaterThan(oneCoach);
      const onlyA = computeWeeklyTrainingPoints(20, 0.2, [
        { level: 3, trainedSkill: "pace" },
      ]);
      const onlyB = computeWeeklyTrainingPoints(20, 0.2, [
        { level: 4, trainedSkill: "passing" },
      ]);
      expect(twoCoaches).toBeCloseTo(onlyA + onlyB, 5);
    });

    it("scales with the assigned coach level", () => {
      const level1 = computeWeeklyTrainingPoints(20, 0.2, [
        { level: 1, trainedSkill: "pace" },
      ]);
      const level5 = computeWeeklyTrainingPoints(20, 0.2, [
        { level: 5, trainedSkill: "pace" },
      ]);
      expect(level5).toBeGreaterThan(level1);
    });

    it("matches the single-assignment preview math", () => {
      const age = 25;
      const staminaIntensity = 0.3;
      const assignedCoachLevel = 3;
      const bonus = 1 + assignedCoachLevel * 0.05;
      const expected = calculateSpecializedTrainingPoints(
        age,
        staminaIntensity,
        bonus,
      );
      const got = computeWeeklyTrainingPoints(
        age,
        staminaIntensity,
        [{ level: assignedCoachLevel, trainedSkill: "pace" }],
        180,
      );
      expect(got).toBeCloseTo(expected, 5);
    });

    it("applies the appearance exposure to every assignment", () => {
      const age = 25;
      const assignments = [{ level: 3, trainedSkill: "pace" }];
      const noMinutes = computeWeeklyTrainingPoints(age, 0.3, assignments, 0);
      const halfWindow = computeWeeklyTrainingPoints(age, 0.3, assignments, 90);
      const fullWindow = computeWeeklyTrainingPoints(age, 0.3, assignments, 180);
      expect(noMinutes).toBeCloseTo(fullWindow * 0.2, 2);
      expect(halfWindow).toBeCloseTo(fullWindow * 0.6, 2);
    });
  });

  describe("calculateMatchExposure", () => {
    it("returns 20% with no minutes", () => {
      expect(calculateMatchExposure(0)).toBeCloseTo(0.2, 5);
    });

    it("scales linearly to 100% at 180 minutes for outfielders", () => {
      expect(calculateMatchExposure(90)).toBeCloseTo(0.6, 5);
      expect(calculateMatchExposure(180)).toBeCloseTo(1.0, 5);
      expect(calculateMatchExposure(250)).toBeCloseTo(1.0, 5);
    });

    it("scales linearly to 100% at 90 minutes for goalkeepers", () => {
      expect(calculateMatchExposure(0, true)).toBeCloseTo(0.2, 5);
      expect(calculateMatchExposure(45, true)).toBeCloseTo(0.6, 5);
      expect(calculateMatchExposure(90, true)).toBeCloseTo(1.0, 5);
      expect(calculateMatchExposure(180, true)).toBeCloseTo(1.0, 5);
    });

    it("treats missing / negative minutes as no minutes", () => {
      expect(calculateMatchExposure(undefined as unknown as number)).toBeCloseTo(0.2, 5);
      expect(calculateMatchExposure(-10)).toBeCloseTo(0.2, 5);
    });
  });

  describe("getMaxPlayersForRole", () => {
    it("caps goalkeeper coach at 2 players and outfield coaches at 3", () => {
      expect(getMaxPlayersForRole(StaffRole.GOALKEEPER_COACH)).toBe(2);
      expect(getMaxPlayersForRole(StaffRole.TECHNICAL_COACH)).toBe(3);
      expect(getMaxPlayersForRole(StaffRole.STRENGTH_COACH)).toBe(3);
      expect(getMaxPlayersForRole(StaffRole.PSYCHOLOGY_COACH)).toBe(3);
      expect(getMaxPlayersForRole(StaffRole.SET_PIECE_COACH)).toBe(3);
      expect(getMaxPlayersForRole(StaffRole.TEAM_DOCTOR)).toBe(5);
    });
  });

  describe("getSkillTrainingSpeed", () => {
    // Regression: the speed map used to carry GK keys with a `gk_`
    // prefix (e.g. `gk_reflexes`), which never matched the runtime
    // skill keys returned by `getPlayerSkillKeys(true)` so every GK
    // training silently fell back to 1.0. The map now uses the
    // un-prefixed keys shared with the outfield mental category, and
    // this block pins the contract so a future rename can't re-introduce
    // the prefix mismatch.
    it("returns the designed speed for every GK-only skill", () => {
      // The three GK-only skills must hit the dedicated multipliers
      // (0.85/0.92/1.15) — NOT the 1.0 fallback.
      expect(getSkillTrainingSpeed("reflexes")).toBeCloseTo(0.85, 5);
      expect(getSkillTrainingSpeed("handling")).toBeCloseTo(0.92, 5);
      expect(getSkillTrainingSpeed("aerial")).toBeCloseTo(1.15, 5);
    });

    it("returns the designed speed for every outfield skill", () => {
      expect(getSkillTrainingSpeed("pace")).toBeCloseTo(0.9, 5);
      expect(getSkillTrainingSpeed("strength")).toBeCloseTo(1.1, 5);
      expect(getSkillTrainingSpeed("finishing")).toBeCloseTo(0.88, 5);
      expect(getSkillTrainingSpeed("defending")).toBeCloseTo(0.9, 5);
      expect(getSkillTrainingSpeed("dribbling")).toBeCloseTo(0.95, 5);
      expect(getSkillTrainingSpeed("passing")).toBeCloseTo(0.92, 5);
      // mental skills (shared between GK and outfield)
      expect(getSkillTrainingSpeed("positioning")).toBeCloseTo(1.1, 5);
      expect(getSkillTrainingSpeed("composure")).toBeCloseTo(1.2, 5);
    });

    it("boosts set-piece skills by 3x to make them trainable as optional skills", () => {
      expect(getSkillTrainingSpeed("freeKicks")).toBe(3.0);
      expect(getSkillTrainingSpeed("penalties")).toBe(3.0);
    });

    it("returns 1.0 for unknown skill keys (safe fallback)", () => {
      expect(getSkillTrainingSpeed("unknown_skill")).toBe(1.0);
    });
  });

  describe("estimateWeeksToNextSkillLevel", () => {
    it("rounds up the weeks needed for the next whole level", () => {
      // passing: (10^2 + 20) = 120 cost at level 10 / 0.92 speed = ~130.43 points; 50/week => 3 weeks
      expect(estimateWeeksToNextSkillLevel(10, 12, 50, "passing")).toBe(3);
    });

    it("shows 1 week when the player is already close to the next integer", () => {
      expect(estimateWeeksToNextSkillLevel(10.9, 12, 50, "passing")).toBe(1);
    });

    it("returns null when the next whole level is beyond potential", () => {
      expect(estimateWeeksToNextSkillLevel(10.2, 10.95, 50, "passing")).toBeNull();
    });

    it("returns null without weekly points or with an already maxed skill", () => {
      expect(estimateWeeksToNextSkillLevel(10, 12, 0, "passing")).toBeNull();
      expect(estimateWeeksToNextSkillLevel(12, 12, 50, "passing")).toBeNull();
    });
  });
});

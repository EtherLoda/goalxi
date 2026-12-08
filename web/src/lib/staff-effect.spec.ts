import {
  getAcademyStaffEffect,
  getSeniorStaffEffect,
} from "./staff-effect";

describe("staff-effect", () => {
  it("computes senior staff effects by role and level", () => {
    expect(getSeniorStaffEffect("team_doctor", 1)).toEqual({
      kind: "team_doctor",
      percent: 20,
    });
    expect(getSeniorStaffEffect("team_doctor", 5)).toEqual({
      kind: "team_doctor",
      percent: 100,
    });
    expect(getSeniorStaffEffect("fitness_coach", 4)).toEqual({
      kind: "fitness_coach",
      recoveryPercent: 20,
      injuryReductionPercent: 32,
    });
    expect(getSeniorStaffEffect("fitness_coach", 5)).toEqual({
      kind: "fitness_coach",
      recoveryPercent: 25,
      injuryReductionPercent: 40,
    });
    expect(getSeniorStaffEffect("technical_coach", 5)).toEqual({
      kind: "specialist_coach",
      role: "technical_coach",
      percent: 25,
    });
    expect(getSeniorStaffEffect("psychology_expert", 2)).toEqual({
      kind: "psychology_expert",
      equilibriumBonus: 0.4,
      equilibriumTarget: 5.9,
    });
    expect(getSeniorStaffEffect("psychology_expert", 5)).toEqual({
      kind: "psychology_expert",
      equilibriumBonus: 1.0,
      equilibriumTarget: 6.5,
    });
    expect(getSeniorStaffEffect("tactical_assistant", 5)).toEqual({
      kind: "none",
    });
    expect(getSeniorStaffEffect("finance_director", 1)).toEqual({
      kind: "finance_director",
      sponsorshipPercent: 4,
      fansPerTick: 20,
    });
    expect(getSeniorStaffEffect("finance_director", 5)).toEqual({
      kind: "finance_director",
      sponsorshipPercent: 20,
      fansPerTick: 100,
    });
  });

  it("computes academy staff effects by role and level", () => {
    expect(getAcademyStaffEffect("coach", 1)).toEqual({
      kind: "coach",
      percent: 4,
    });
    expect(getAcademyStaffEffect("coach", 3)).toEqual({
      kind: "coach",
      percent: 12,
    });
    expect(getAcademyStaffEffect("scout", 2)).toEqual({
      kind: "scout",
      calls: 2,
    });
    expect(getAcademyStaffEffect("analyst", 3)).toEqual({
      kind: "analyst",
      bonus: 3,
      total: 4,
    });
  });
});

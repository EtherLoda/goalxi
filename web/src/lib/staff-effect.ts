export const SENIOR_COACH_BONUS_PCT_PER_LEVEL = 5;
export const FITNESS_COACH_INJURY_REDUCTION_PCT_PER_LEVEL = 8;
export const TEAM_DOCTOR_BONUS_PCT_PER_LEVEL = 20;
export const PSYCHOLOGY_EXPERT_EQUILIBRIUM_BONUS_PER_LEVEL = 0.2;
export const MORALE_BASE_EQUILIBRIUM = 5.5;
export const MARKETING_DIRECTOR_SPONSOR_BONUS_PCT_PER_LEVEL = 4;
export const MARKETING_DIRECTOR_FANS_PER_TICK_PER_LEVEL = 20;

export const YOUTH_COACH_BONUS_PCT_PER_LEVEL = 4;
export const YOUTH_ANALYST_BASE_OBSERVATION_POINTS = 1;

export type SpecialistCoachRole =
  | "strength_coach"
  | "technical_coach"
  | "psychology_coach"
  | "set_piece_coach"
  | "goalkeeper_coach";

export type SeniorStaffEffect =
  | {
      kind: "fitness_coach";
      recoveryPercent: number;
      injuryReductionPercent: number;
    }
  | { kind: "specialist_coach"; role: SpecialistCoachRole; percent: number }
  | { kind: "team_doctor"; percent: number }
  | {
      kind: "psychology_expert";
      equilibriumBonus: number;
      equilibriumTarget: number;
    }
  | {
      kind: "finance_director";
      sponsorshipPercent: number;
      fansPerTick: number;
    }
  | { kind: "none" };

export type AcademyRole = "coach" | "scout" | "analyst";

export type AcademyStaffEffect =
  | { kind: "coach"; percent: number }
  | { kind: "scout"; calls: number }
  | { kind: "analyst"; bonus: number; total: number };

const SPECIALIST_ROLES = new Set<string>([
  "strength_coach",
  "technical_coach",
  "psychology_coach",
  "set_piece_coach",
  "goalkeeper_coach",
]);

function normalizeLevel(level: number, maxLevel: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(maxLevel, Math.floor(level)));
}

export function getSeniorStaffEffect(
  role: string,
  level: number,
): SeniorStaffEffect {
  const safeLevel = normalizeLevel(level, 5);

  if (role === "fitness_coach") {
    return {
      kind: "fitness_coach",
      recoveryPercent: safeLevel * SENIOR_COACH_BONUS_PCT_PER_LEVEL,
      injuryReductionPercent:
        safeLevel * FITNESS_COACH_INJURY_REDUCTION_PCT_PER_LEVEL,
    };
  }

  if (SPECIALIST_ROLES.has(role)) {
    return {
      kind: "specialist_coach",
      role: role as SpecialistCoachRole,
      percent: safeLevel * SENIOR_COACH_BONUS_PCT_PER_LEVEL,
    };
  }

  if (role === "team_doctor") {
    return {
      kind: "team_doctor",
      percent: safeLevel * TEAM_DOCTOR_BONUS_PCT_PER_LEVEL,
    };
  }

  if (role === "psychology_expert") {
    const equilibriumBonus =
      Math.round(safeLevel * PSYCHOLOGY_EXPERT_EQUILIBRIUM_BONUS_PER_LEVEL * 10) / 10;
    return {
      kind: "psychology_expert",
      equilibriumBonus,
      equilibriumTarget:
        Math.round((MORALE_BASE_EQUILIBRIUM + equilibriumBonus) * 10) / 10,
    };
  }

  if (role === "finance_director") {
    return {
      kind: "finance_director",
      sponsorshipPercent:
        safeLevel * MARKETING_DIRECTOR_SPONSOR_BONUS_PCT_PER_LEVEL,
      fansPerTick: safeLevel * MARKETING_DIRECTOR_FANS_PER_TICK_PER_LEVEL,
    };
  }

  return { kind: "none" };
}

export function getAcademyStaffEffect(
  role: AcademyRole,
  level: number,
): AcademyStaffEffect {
  const safeLevel = normalizeLevel(level, 3);

  if (role === "coach") {
    return {
      kind: "coach",
      percent: safeLevel * YOUTH_COACH_BONUS_PCT_PER_LEVEL,
    };
  }

  if (role === "scout") {
    return {
      kind: "scout",
      calls: safeLevel,
    };
  }

  return {
    kind: "analyst",
    bonus: safeLevel,
    total: YOUTH_ANALYST_BASE_OBSERVATION_POINTS + safeLevel,
  };
}

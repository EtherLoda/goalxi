import { GAME_SETTINGS } from '../constants/game.constants';
import {
  getSkillUpgradeCost,
  getSkillTrainingSpeed,
} from '../constants/training.constants';
import { GK_KEYS, OUTFIELD_KEYS } from '../constants/youth-keys.constants';
import type { YouthSkillKey } from '../constants/youth-keys.constants';
import type { PlayerSkills } from '../entities/player.entity';
import { computeYouthTpCeiling } from './adult-training-tp';
import { getSkillLevel, setSkillLevel } from './training-calculator';

/**
 * RFC 0002 youth academy — the maths, with no I/O.
 *
 * Everything in this file is a pure function so the weekly settlement, the
 * API read models and the tests all agree on the same numbers. The frozen
 * predecessor (./youth-progression.ts) is deliberately NOT imported: it
 * grows a player every week with no exposure gate, which is the exact
 * behaviour RFC 0002 replaced.
 */

/** Age at which a youth player enters the academy (D19). */
export const YOUTH_INTAKE_MIN_AGE = 15;
export const YOUTH_INTAKE_MAX_AGE = 16;

/** A youth is purged the week he turns 17 (D19). */
/**
 * D19, revised 2026-11-23: promotion opens at 17y 0d, and a youth who is
 * still unpromoted on his 19th birthday leaves at the next weekly tick.
 */
export const YOUTH_PURGE_AGE = 19;

/** Absolute cap on a single skill level, shared with the senior domain. */
export const YOUTH_SKILL_MAX = 20;

/**
 * Youth base training points per game-year (`440 / 11 = 40` TP/week).
 * Derived per-year just like senior `BASE_WEEKLY_TRAINING_PER_YEAR` (880/yr =
 * 80/wk) so low-level youth prospects develop cleanly without out-training
 * senior players once skills climb.
 */
export const YOUTH_BASE_WEEKLY_TRAINING_PER_YEAR = 440;

/** Base weekly youth training points (derived: 40 TP/week at 11 weeks/season). */
export function getYouthBaseWeeklyTp(): number {
  return YOUTH_BASE_WEEKLY_TRAINING_PER_YEAR / GAME_SETTINGS.SEASON_LENGTH_WEEKS;
}

/**
 * Youth age curve: younger players train faster, starting at 1.00 on exact
 * 15y 0d and decaying linearly by 8% per game-year down to 0.68 at 19y+.
 *
 * Integer milestone table retained for reference/inspection:
 *   15y0d -> 1.00 | 16y0d -> 0.92 | 17y0d -> 0.84 | 18y0d -> 0.76 | 19y0d+ -> 0.68
 */
export const YOUTH_AGE_FACTOR_DECAY_PER_YEAR = 0.08;
export const YOUTH_AGE_FACTOR_FLOOR = 0.68;

export const YOUTH_AGE_FACTOR: Readonly<Record<number, number>> = Object.freeze({
  14: 1.00,
  15: 1.00,
  16: 0.92,
  17: 0.84,
  18: 0.76,
  19: 0.68,
});

/**
 * Continuous youth age multiplier: `1.0` at exact age 15.0 (15y 0d) and below,
 * decreasing linearly by `YOUTH_AGE_FACTOR_DECAY_PER_YEAR` (0.08/year) down to
 * `YOUTH_AGE_FACTOR_FLOOR` (0.68) at age 19.0+.
 */
export function youthAgeFactor(age: number): number {
  const safeAge = Number.isFinite(age) ? age : YOUTH_INTAKE_MIN_AGE;
  if (safeAge <= YOUTH_INTAKE_MIN_AGE) return 1.0;
  if (safeAge >= YOUTH_PURGE_AGE) return YOUTH_AGE_FACTOR_FLOOR;
  const raw = 1.0 - YOUTH_AGE_FACTOR_DECAY_PER_YEAR * (safeAge - YOUTH_INTAKE_MIN_AGE);
  return Math.round(Math.max(YOUTH_AGE_FACTOR_FLOOR, Math.min(1.0, raw)) * 10000) / 10000;
}

export const YOUTH_TRAINING_FOCUSES = [
  'physical',
  'technical',
  'mental',
  'setPieces',
] as const;

export type YouthTrainingFocus = (typeof YOUTH_TRAINING_FOCUSES)[number];

export const DEFAULT_YOUTH_TRAINING_FOCUS: YouthTrainingFocus = 'physical';

const LEGACY_YOUTH_TRAINING_FOCUS_MAP: Readonly<Record<string, YouthTrainingFocus>> =
  Object.freeze({
    attacking: 'technical',
    defending: 'technical',
    goalkeeper: 'technical',
  });

const YOUTH_FOCUS_SKILLS: Readonly<
  Record<YouthTrainingFocus, { outfield: readonly YouthSkillKey[]; gk: readonly YouthSkillKey[] }>
> = Object.freeze({
  physical: {
    outfield: ['pace', 'strength'],
    gk: ['pace', 'strength'],
  },
  technical: {
    outfield: ['finishing', 'passing', 'dribbling', 'defending'],
    gk: ['reflexes', 'handling', 'aerial'],
  },
  mental: {
    outfield: ['positioning', 'composure'],
    gk: ['positioning', 'composure'],
  },
  setPieces: {
    outfield: ['freeKicks', 'penalties'],
    gk: ['freeKicks', 'penalties'],
  },
});

export function isYouthTrainingFocus(value: unknown): value is YouthTrainingFocus {
  return (
    typeof value === 'string' &&
    (YOUTH_TRAINING_FOCUSES as readonly string[]).includes(value)
  );
}

export function normalizeYouthTrainingFocus(value: unknown): YouthTrainingFocus {
  if (isYouthTrainingFocus(value)) return value;
  if (typeof value === 'string' && value in LEGACY_YOUTH_TRAINING_FOCUS_MAP) {
    return LEGACY_YOUTH_TRAINING_FOCUS_MAP[value];
  }
  return DEFAULT_YOUTH_TRAINING_FOCUS;
}

/**
 * Skill pool trained under a given youth academy focus category:
 * - physical: pace, strength (outfield + GK)
 * - technical: finishing, passing, dribbling, defending (outfield) / reflexes, handling, aerial (GK)
 * - mental: positioning, composure (outfield + GK)
 * - setPieces: freeKicks, penalties (outfield + GK)
 */
export function youthTrainingFocusSkills(
  focus: YouthTrainingFocus,
  isGoalkeeper: boolean,
): readonly YouthSkillKey[] {
  const bucket = YOUTH_FOCUS_SKILLS[focus] ?? YOUTH_FOCUS_SKILLS[DEFAULT_YOUTH_TRAINING_FOCUS];
  return isGoalkeeper ? bucket.gk : bucket.outfield;
}

export function canYouthPlayerTrainFocus(
  focus: YouthTrainingFocus,
  isGoalkeeper: boolean,
): boolean {
  return youthTrainingFocusSkills(focus, isGoalkeeper).length > 0;
}

/**
 * Draw this week's training skill within the academy's chosen focus category,
 * weighted by the player's position group (`YOUTH_POSITION_WEIGHTS`).
 */
export function rollFocusTrainingSkill(
  focus: YouthTrainingFocus,
  isGoalkeeper: boolean,
  position?: string | null,
  random: () => number = Math.random,
): YouthSkillKey {
  const pool = youthTrainingFocusSkills(focus, isGoalkeeper);
  if (pool.length === 0) {
    return rollTrainingSkill(isGoalkeeper ? 'GK' : position, random);
  }
  const weights = trainingWeightsForPosition(isGoalkeeper ? 'GK' : position);
  let total = 0;
  for (const key of pool) {
    total += Math.max(0, weights[key] ?? 0);
  }
  if (total > 0) {
    let roll = Math.max(0, Math.min(0.9999999, random())) * total;
    for (const key of pool) {
      const weight = Math.max(0, weights[key] ?? 0);
      if (weight <= 0) continue;
      roll -= weight;
      if (roll <= 0) return key;
    }
  }
  const index = Math.floor(Math.max(0, Math.min(0.9999999, random())) * pool.length);
  return pool[index];
}

export type YouthPositionGroup = 'GK' | 'CB' | 'FB' | 'DM' | 'CM' | 'AMW' | 'ST';

const POSITION_GROUP_MAP: Readonly<Record<string, YouthPositionGroup>> = Object.freeze({
  GK: 'GK',
  CD: 'CB', CBL: 'CB', CBR: 'CB', CDL: 'CB', CDR: 'CB', SW: 'CB', CB: 'CB',
  LCB: 'CB', RCB: 'CB',
  LB: 'FB', RB: 'FB', WBL: 'FB', WBR: 'FB',
  DM: 'DM', DML: 'DM', DMR: 'DM', CDM: 'DM', CDM1: 'DM', CDM2: 'DM',
  CM: 'CM', CML: 'CM', CMR: 'CM', LCM: 'CM', RCM: 'CM',
  AM: 'AMW', AML: 'AMW', AMR: 'AMW', LAM: 'AMW', RAM: 'AMW', CAM: 'AMW',
  LW: 'AMW', RW: 'AMW', LM: 'AMW', RM: 'AMW',
  CF: 'ST', CFL: 'ST', CFR: 'ST', ST: 'ST', LST: 'ST', RST: 'ST',
});

/** Fold any senior position code into one of the seven training groups. */
export function trainingPositionGroup(position?: string | null): YouthPositionGroup {
  if (!position) return 'CM';
  return POSITION_GROUP_MAP[position.toUpperCase()] ?? 'CM';
}

/**
 * Training weights per group (D14/D15). Each row sums to exactly 1.00:
 * 60% primary attributes, 30% secondary, 10% long tail. The weekly slot
 * draws ONE skill from this distribution, so a centre-back who rolls
 * 'penalties' burns his week — that is the intended risk, and it is why
 * the weights are published in the blueprint instead of hidden.
 */
export const YOUTH_POSITION_WEIGHTS: Readonly<
  Record<YouthPositionGroup, Readonly<Partial<Record<YouthSkillKey, number>>>>
> = Object.freeze({
  GK: { reflexes: 0.32, handling: 0.28, aerial: 0.18, positioning: 0.12, composure: 0.04, pace: 0.02, strength: 0.02, freeKicks: 0.01, penalties: 0.01 },
  CB: { defending: 0.28, strength: 0.18, positioning: 0.14, pace: 0.12, composure: 0.10, passing: 0.08, dribbling: 0.04, finishing: 0.03, freeKicks: 0.02, penalties: 0.01 },
  FB: { pace: 0.26, defending: 0.22, positioning: 0.12, passing: 0.12, dribbling: 0.10, strength: 0.08, composure: 0.05, finishing: 0.03, freeKicks: 0.01, penalties: 0.01 },
  DM: { defending: 0.26, positioning: 0.20, passing: 0.14, composure: 0.12, strength: 0.10, pace: 0.08, dribbling: 0.05, finishing: 0.03, freeKicks: 0.01, penalties: 0.01 },
  CM: { passing: 0.24, dribbling: 0.16, positioning: 0.14, composure: 0.12, defending: 0.10, pace: 0.08, finishing: 0.06, strength: 0.05, freeKicks: 0.03, penalties: 0.02 },
  AMW: { dribbling: 0.24, passing: 0.20, pace: 0.16, finishing: 0.14, composure: 0.10, positioning: 0.06, strength: 0.05, defending: 0.03, freeKicks: 0.01, penalties: 0.01 },
  ST: { finishing: 0.30, pace: 0.18, positioning: 0.12, composure: 0.12, strength: 0.12, dribbling: 0.06, passing: 0.05, defending: 0.02, freeKicks: 0.02, penalties: 0.01 },
});

export function trainingWeightsForPosition(
  position?: string | null,
): Readonly<Partial<Record<YouthSkillKey, number>>> {
  return YOUTH_POSITION_WEIGHTS[trainingPositionGroup(position)];
}

/**
 * Draw this week's training skill for a player at `position` (D15).
 *
 * Deterministic given `random`, which is what makes the weekly settlement
 * replayable: the tick stores the rolled key in youth_training_log, so a
 * retry can reproduce the same draw instead of re-rolling and double-
 * training the squad.
 */
export function rollTrainingSkill(
  position: string | null | undefined,
  random: () => number = Math.random,
): YouthSkillKey {
  const weights = trainingWeightsForPosition(position);
  const isGoalkeeper = trainingPositionGroup(position) === 'GK';
  const keys = isGoalkeeper ? GK_KEYS : OUTFIELD_KEYS;
  let total = 0;
  for (const key of keys) total += weights[key] ?? 0;
  let roll = random() * total;
  for (const key of keys) {
    const weight = weights[key] ?? 0;
    if (weight <= 0) continue;
    roll -= weight;
    if (roll <= 0) return key;
  }
  return keys[keys.length - 1];
}

/* ------------------------------------------------------------------ */
/* Quality: academy rating x personality x coach (4.2)                 */
/* ------------------------------------------------------------------ */

/**
 * Three multipliers, one job each: the star rating is what the club has
 * earned, personality is the player, the coach is the weekly spend.
 *
 * A fourth "facility" multiplier (Lv1 0.95 ... Lv5 1.15) used to sit here
 * and was removed on 2026-11-18: it multiplied exactly the same weekly TP
 * as the coach, so the two upgrade buttons were indistinguishable — a
 * manager simply bought both. The team_academy.facility_level column went
 * with it (migration 1789640000000).
 */
/** Training speed by star (2026-11-23): ★1 100%, +4% per star, ★5 116%. */
export const ACADEMY_RATING_MULTIPLIER: Readonly<Record<number, number>> = Object.freeze({
  1: 1.00, 2: 1.04, 3: 1.08, 4: 1.12, 5: 1.16,
});

export type YouthPersonality = 'professional' | 'balanced' | 'casual' | 'volatile';

export const PERSONALITY_MULTIPLIER: Readonly<Record<YouthPersonality, number>> = Object.freeze({
  professional: 1.10,
  balanced: 1.00,
  volatile: 0.95,
  casual: 0.90,
});

/** Each youth-coach level adds 4% to the whole academy (D13: one coach). */
export const YOUTH_COACH_BONUS_PER_LEVEL = 0.04;
export const YOUTH_COACH_MAX_LEVEL = 5;

export interface YouthQualityInput {
  academyRating: number;
  personality?: YouthPersonality | string | null;
  coachLevel?: number | null;
}

export interface YouthQualityBreakdown {
  academy: number;
  personality: number;
  coach: number;
  quality: number;
}

const round4 = (value: number): number => Math.round(value * 10000) / 10000;
const round2 = (value: number): number => Math.round(value * 100) / 100;
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function computeYouthQuality(input: YouthQualityInput): YouthQualityBreakdown {
  const academy = ACADEMY_RATING_MULTIPLIER[clamp(Math.round(input.academyRating), 1, 5)];
  const personalityKey = (input.personality ?? 'balanced') as YouthPersonality;
  const personality = PERSONALITY_MULTIPLIER[personalityKey] ?? PERSONALITY_MULTIPLIER.balanced;
  const coachLevel = clamp(Math.round(input.coachLevel ?? 0), 0, YOUTH_COACH_MAX_LEVEL);
  const coach = 1 + coachLevel * YOUTH_COACH_BONUS_PER_LEVEL;
  return {
    academy,
    personality,
    coach,
    quality: round4(academy * personality * coach),
  };
}

/* ------------------------------------------------------------------ */
/* Weekly TP (4.1)                                                      */
/* ------------------------------------------------------------------ */

/** Exposure for a youth match: only a full 90 earns the full week (D16). */
export function exposureFromMinutes(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return clamp(minutes / 90, 0, 1);
}

export interface YouthTpInput {
  age: number;
  quality: number;
  exposure: number;
}

export interface YouthTpCalculation {
  base: number;
  ageFactor: number;
  quality: number;
  exposure: number;
  raw: number;
  cap: number;
  tp: number;
  capped: boolean;
}

/**
 * TP_week = min(youthBase x youthAgeFactor(exactAge) x quality x exposure, 0.95 x adultMaxTp).
 *
 * The cap is the anti-exploit clause (D9): no academy, however well
 * funded, may out-train a same-age senior with a full coaching staff.
 */
export function computeYouthTp(input: YouthTpInput): YouthTpCalculation {
  const base = getYouthBaseWeeklyTp();
  const ageFactor = youthAgeFactor(input.age);
  const quality = Number.isFinite(input.quality) ? Math.max(0, input.quality) : 0;
  const exposure = clamp(Number.isFinite(input.exposure) ? input.exposure : 0, 0, 1);
  const raw = base * ageFactor * quality * exposure;
  const cap = computeYouthTpCeiling(input.age);
  const tp = round2(Math.min(raw, cap));
  return {
    base,
    ageFactor,
    quality: round4(quality),
    exposure: round4(exposure),
    raw: round2(raw),
    cap,
    tp,
    capped: raw > cap,
  };
}

/**
 * Apply a week's training points to a single skill, the way the senior
 * distributor does: pay the level cost in full, and leave a fractional
 * remainder on the last level when the pool runs out.
 */
export interface YouthSkillGain {
  skill: YouthSkillKey;
  from: number;
  to: number;
  spent: number;
  maxed: boolean;
}

export function applyYouthTp(
  currentSkills: PlayerSkills,
  potentialSkills: PlayerSkills,
  skill: YouthSkillKey,
  tp: number,
): YouthSkillGain {
  const from = getSkillLevel(currentSkills, skill);
  const potential = Math.min(getSkillLevel(potentialSkills, skill), YOUTH_SKILL_MAX);
  const speed = getSkillTrainingSpeed(skill);
  let level = from;
  let pool = Math.max(0, Number.isFinite(tp) ? tp : 0);
  let spent = 0;
  for (let guard = 0; guard < 40 && pool > 1e-9; guard += 1) {
    if (level + 1e-9 >= potential) break;
    const cost = getSkillUpgradeCost(Math.floor(level)) / speed;
    if (pool + 1e-9 >= cost) {
      pool -= cost;
      spent += cost;
      level += 1;
    } else {
      spent += pool;
      level += pool / cost;
      pool = 0;
    }
  }
  const to = round4(Math.min(level, potential));
  setSkillLevel(currentSkills, skill, to);
  return { skill, from, to, spent: round4(spent), maxed: to + 1e-9 >= potential };
}

/* ------------------------------------------------------------------ */
/* Age, purge, readiness (4.11 / 5)                                    */
/* ------------------------------------------------------------------ */

export function youthAgeFromCreatedDay(createdDay: number, currentDay: number): number {
  return Math.floor((currentDay - createdDay) / GAME_SETTINGS.DAYS_PER_YEAR);
}

/** D19 (revised): the week a youth turns 19 unpromoted he leaves the academy. */
export function shouldPurgeYouth(age: number): boolean {
  return Number.isFinite(age) && age >= YOUTH_PURGE_AGE;
}

export type YouthReadinessBand = 'blocked' | 'caution' | 'ready';

export const YOUTH_READY_THRESHOLD = 0.45;
export const YOUTH_BLOCKED_THRESHOLD = 0.30;

/** Age maturity table, linearly interpolated between whole years. */
const AGE_MATURITY: ReadonlyArray<[number, number]> = [
  [15, 0.20], [16, 0.45], [17, 0.70], [18, 0.85], [19, 1.00],
];

export function youthAgeMaturity(age: number): number {
  const value = Number.isFinite(age) ? age : 15;
  if (value <= AGE_MATURITY[0][0]) return AGE_MATURITY[0][1];
  for (let i = 1; i < AGE_MATURITY.length; i += 1) {
    const [upperAge, upperValue] = AGE_MATURITY[i];
    if (value <= upperAge) {
      const [lowerAge, lowerValue] = AGE_MATURITY[i - 1];
      const t = (value - lowerAge) / (upperAge - lowerAge);
      return round4(lowerValue + (upperValue - lowerValue) * t);
    }
  }
  return AGE_MATURITY[AGE_MATURITY.length - 1][1];
}

export interface YouthReadinessInput {
  overall: number;
  seniorPositionMedian: number;
  age: number;
  hasPreContract: boolean;
}

export interface YouthReadinessResult {
  score: number;
  band: YouthReadinessBand;
  overallRatio: number;
  ageMaturity: number;
  contractReadiness: number;
}

/**
 * Promotion readiness = 0.5 x OVR vs senior median + 0.3 x age + 0.2 x
 * contract. Purely advisory (D6): the manager decides, the score explains.
 */
export function youthReadiness(input: YouthReadinessInput): YouthReadinessResult {
  const median = input.seniorPositionMedian > 0 ? input.seniorPositionMedian : input.overall;
  const overallRatio = round4(clamp(median > 0 ? input.overall / median : 0, 0, 1.2));
  const ageMaturity = youthAgeMaturity(input.age);
  const contractReadiness = input.hasPreContract ? 1 : 0.5;
  const score = round4(
    clamp(0.5 * Math.min(overallRatio, 1) + 0.3 * ageMaturity + 0.2 * contractReadiness, 0, 1),
  );
  const band: YouthReadinessBand =
    score >= YOUTH_READY_THRESHOLD ? 'ready' : score >= YOUTH_BLOCKED_THRESHOLD ? 'caution' : 'blocked';
  return { score, band, overallRatio, ageMaturity, contractReadiness };
}


/* ------------------------------------------------------------------ */
/* Light match model (M1-4)                                            */
/* ------------------------------------------------------------------ */

export const YOUTH_HOME_LAMBDA = 1.35;
export const YOUTH_AWAY_LAMBDA = 1.10;
export const YOUTH_STRENGTH_SLOPE = 0.9;
export const YOUTH_MIN_LAMBDA = 0.15;

function samplePoisson(lambda: number, random: () => number): number {
  if (lambda <= 0) return 0;
  const limit = Math.exp(-lambda);
  let product = 1;
  let goals = 0;
  do {
    goals += 1;
    product *= random();
  } while (product > limit && goals < 15);
  return goals - 1;
}

export interface YouthMatchSimInput {
  homeStrength: number;
  awayStrength: number;
  random?: () => number;
}

export interface YouthMatchSimResult {
  homeGoals: number;
  awayGoals: number;
  homeLambda: number;
  awayLambda: number;
}

/**
 * Deliberately NOT the senior engine: a youth match is a scoring context
 * for exposure and morale, not a tactical simulation. Two Poisson draws
 * with a strength-shifted mean land on the same league-wide distribution
 * (home ~1.35, away ~1.10, ~27% draws) at a fraction of the cost.
 */
export function simulateYouthMatch(input: YouthMatchSimInput): YouthMatchSimResult {
  const random = input.random ?? Math.random;
  const diff = clamp((input.homeStrength - input.awayStrength) / 100, -0.6, 0.6);
  const homeLambda = Math.max(YOUTH_MIN_LAMBDA, YOUTH_HOME_LAMBDA + YOUTH_STRENGTH_SLOPE * diff);
  const awayLambda = Math.max(YOUTH_MIN_LAMBDA, YOUTH_AWAY_LAMBDA - YOUTH_STRENGTH_SLOPE * diff);
  return {
    homeGoals: samplePoisson(homeLambda, random),
    awayGoals: samplePoisson(awayLambda, random),
    homeLambda: round2(homeLambda),
    awayLambda: round2(awayLambda),
  };
}

/* ------------------------------------------------------------------ */
/* Pool pairing (M1-3)                                                 */
/* ------------------------------------------------------------------ */

export interface PoolEntry {
  teamId: number;
  rating: number;
  joinedAt: number;
}

export interface PoolPairing {
  pairs: Array<[PoolEntry, PoolEntry]>;
  leftovers: PoolEntry[];
}

/** Pair the pool by closest academy rating; the odd team out plays a bot. */
export function pairPoolTeams(entries: readonly PoolEntry[]): PoolPairing {
  const sorted = [...entries].sort((a, b) =>
    a.rating === b.rating ? a.joinedAt - b.joinedAt : a.rating - b.rating,
  );
  const pairs: Array<[PoolEntry, PoolEntry]> = [];
  const leftovers: PoolEntry[] = [];
  for (let i = 0; i + 1 < sorted.length; i += 2) {
    pairs.push([sorted[i], sorted[i + 1]]);
  }
  if (sorted.length % 2 === 1) leftovers.push(sorted[sorted.length - 1]);
  return { pairs, leftovers };
}

/* ------------------------------------------------------------------ */
/* Injuries (4.6, no-fatigue version, 2026-11-23)                       */
/* ------------------------------------------------------------------ */

/** Chance a starter picks up an injury in the weekly youth match. */
export const YOUTH_INJURY_RATE = 0.012;
/** Share of injuries that are severe. */
export const YOUTH_SEVERE_SHARE = 0.15;
export const YOUTH_INJURY_TYPES = ['muscle', 'ligament', 'joint', 'head', 'other'] as const;

export interface YouthInjuryRoll {
  state: 'minor' | 'severe';
  type: (typeof YOUTH_INJURY_TYPES)[number];
  /** Weeks out: minor 1, severe 2-4. */
  weeks: number;
}

/**
 * Roll one starter's match injury. Returns null when he stays fit.
 * Minor = out 1 week; severe = out 2-4 weeks. The blueprint's permanent
 * potential -1 for severe injuries is NOT applied yet (see dev plan 16.4).
 */
export function rollYouthInjury(random: () => number = Math.random): YouthInjuryRoll | null {
  if (random() >= YOUTH_INJURY_RATE) return null;
  const severe = random() < YOUTH_SEVERE_SHARE;
  const type = YOUTH_INJURY_TYPES[Math.min(YOUTH_INJURY_TYPES.length - 1, Math.floor(random() * YOUTH_INJURY_TYPES.length))];
  const weeks = severe ? 2 + Math.floor(random() * 3) : 1;
  return { state: severe ? 'severe' : 'minor', type, weeks };
}

/* ------------------------------------------------------------------ */
/* Weekly youth match schedule & default lineup (2026-12)              */
/* ------------------------------------------------------------------ */

/** Youth fixtures kick off every Wednesday (Monday + 2 days) at 06:00 UTC (14:00 Beijing). */
export const YOUTH_MATCH_WEEKDAY_OFFSET = 2;
export const YOUTH_MATCH_KICKOFF_HOUR_UTC = 6;
/** Pool matchmaking closes 24h before kickoff (Tuesday 06:00 UTC / 14:00 Beijing). */
export const YOUTH_POOL_CUTOFF_HOURS = 24;

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/**
 * Exact kickoff timestamp (UTC) for a `(season, week)` youth match,
 * anchored to the opening Monday `gameStart`.
 */
export function youthMatchKickoffAt(
  season: number,
  week: number,
  gameStart: Date,
): Date {
  const weekOffset =
    (Math.max(1, season) - 1) * GAME_SETTINGS.SEASON_LENGTH_WEEKS +
    (Math.max(1, week) - 1);
  const mondayMs = gameStart.getTime() + weekOffset * 7 * MS_PER_DAY;
  return new Date(
    mondayMs +
      YOUTH_MATCH_WEEKDAY_OFFSET * MS_PER_DAY +
      YOUTH_MATCH_KICKOFF_HOUR_UTC * MS_PER_HOUR,
  );
}

/** Final pool matchmaking cutoff: 24 hours before Wednesday kickoff (Tuesday 06:00 UTC). */
export function youthPoolCutoffAt(
  season: number,
  week: number,
  gameStart: Date,
): Date {
  return new Date(
    youthMatchKickoffAt(season, week, gameStart).getTime() -
      YOUTH_POOL_CUTOFF_HOURS * MS_PER_HOUR,
  );
}

/** Tactics lock deadline for the `(season, week)` youth match (30 min before kickoff). */
export function youthTacticsDeadlineAt(
  season: number,
  week: number,
  gameStart: Date,
): Date {
  return new Date(
    youthMatchKickoffAt(season, week, gameStart).getTime() -
      GAME_SETTINGS.MATCH_TACTICS_DEADLINE_MINUTES * 60 * 1000,
  );
}

const DEFAULT_YOUTH_OUTFIELD_SLOTS = [
  'LB', 'CBL', 'CB', 'RB',
  'LM', 'CML', 'CM', 'RM',
  'CFL', 'CFR',
] as const;

const DEFAULT_YOUTH_BENCH_OUTFIELD_SLOTS = [
  'BENCH_CB', 'BENCH_FB', 'BENCH_W', 'BENCH_CM', 'BENCH_FW',
] as const;

export interface YouthLineupCandidate {
  id: number;
  isGoalkeeper: boolean;
  injuryWeeks?: number | null;
  currentSkills?: PlayerSkills;
}

/**
 * Deterministic fallback 4-4-2 lineup when a club did not submit tactics
 * before the 30-minute lock deadline:
 *  - Only healthy youth (`injuryWeeks <= 0`) are eligible.
 *  - Picks a GK for the `GK` slot (preferring a training-slot GK if present).
 *  - Forces healthy outfield training-slot holders into the starting X, then
 *    fills the rest by total current skills (tie-break id ASC).
 *  - Places up to 6 remaining healthy youths onto canonical bench slots.
 * Returns `null` if the club cannot field the minimum 9 players (including 1 GK).
 */
export function buildDefaultYouthLineup(
  squad: readonly YouthLineupCandidate[],
  slotIds: readonly number[] = [],
): { formation: string; lineupV2: Record<string, number> } | null {
  const fit = squad.filter((p) => (p.injuryWeeks ?? 0) <= 0);
  const slotSet = new Set(slotIds);
  const skillSum = (p: YouthLineupCandidate): number => {
    const s = p.currentSkills as unknown as Record<string, Record<string, number>> | undefined;
    if (!s) return 0;
    let total = 0;
    for (const group of Object.values(s)) {
      if (group && typeof group === 'object') {
        for (const val of Object.values(group)) {
          if (typeof val === 'number' && Number.isFinite(val)) total += val;
        }
      }
    }
    return total;
  };
  const compareCandidates = (a: YouthLineupCandidate, b: YouthLineupCandidate) => {
    const aSlot = slotSet.has(a.id) ? 1 : 0;
    const bSlot = slotSet.has(b.id) ? 1 : 0;
    if (aSlot !== bSlot) return bSlot - aSlot;
    return skillSum(b) - skillSum(a) || a.id - b.id;
  };

  const gks = fit.filter((p) => p.isGoalkeeper).sort(compareCandidates);
  const outfielders = fit.filter((p) => !p.isGoalkeeper).sort(compareCandidates);

  if (gks.length === 0 || outfielders.length < 8) {
    return null;
  }

  const lineupV2: Record<string, number> = {
    GK: gks[0].id,
  };
  const starterOutfield = outfielders.slice(0, DEFAULT_YOUTH_OUTFIELD_SLOTS.length);
  starterOutfield.forEach((p, idx) => {
    lineupV2[DEFAULT_YOUTH_OUTFIELD_SLOTS[idx]] = p.id;
  });

  if (gks.length > 1) {
    lineupV2.BENCH_GK = gks[1].id;
  }
  const benchOutfield = outfielders.slice(
    DEFAULT_YOUTH_OUTFIELD_SLOTS.length,
    DEFAULT_YOUTH_OUTFIELD_SLOTS.length + DEFAULT_YOUTH_BENCH_OUTFIELD_SLOTS.length,
  );
  benchOutfield.forEach((p, idx) => {
    lineupV2[DEFAULT_YOUTH_BENCH_OUTFIELD_SLOTS[idx]] = p.id;
  });

  return {
    formation: '4-4-2',
    lineupV2,
  };
}


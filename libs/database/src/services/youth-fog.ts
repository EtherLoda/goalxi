import { OUTFIELD_KEYS, GK_KEYS } from '../constants/youth-keys.constants';

/**
 * Youth fog model — per-skill reveal with independent `current` and `potential`
 * sides. A youth starts blank; the channels below reveal individual sides:
 *
 *   training (slotted) -> the trained skill always reveals its missing side
 *                         (current -> potential, potential -> current, neither ->
 *                         50/50 random); if both sides are already known, 1/4
 *                         chance to reveal one random unrevealed side on another
 *                         skill.
 *   training (benched) -> one random non-slotted youth per week reveals one
 *                         random unrevealed side (current or potential).
 *   observation        -> pay 1 point for one current level now.
 *   review             -> pay 2 points for one potential level + tier badge.
 *   scouting           -> a call hands over two current levels and two potential levels.
 *   promotion          -> everything (the payoff of graduating).
 *
 * Storage: one jsonb column on `youth_player` (youth_fog). Legacy `known`,
 * `hits`, and `fullMatches` fields remain safely readable by `normalizeYouthFog`.
 */

/** Physical pair revealed by a fitness test (blueprint 4.7). */
export const YOUTH_PHYSICAL_KEYS = ['pace', 'strength'] as const;

/** Mental pair (retained for reference/constants). */
export const YOUTH_MENTAL_KEYS = ['positioning', 'composure'] as const;

/** Chance to spill over to another unrevealed skill when the trained skill is fully known. */
export const YOUTH_TRAINING_SPILLOVER_CHANCE = 0.25;

/** Observation points granted per week (blueprint 6.1: 3/week). */
export const YOUTH_OBSERVATION_POINTS_PER_WEEK = 3;

/** Cost of one hands-on check (fitness test). */
export const YOUTH_OBSERVE_COST = 1;

/** Cost of a video review - reveals one potential level and the tier. */
export const YOUTH_REVIEW_COST = 2;

export type YouthFogSide = 'current' | 'potential';

export interface YouthFogReveal {
  skill: string;
  side: YouthFogSide;
}

export interface YouthSkillFog {
  /** 1 = the current level is known. */
  current: number;
  /** 1 = the potential level is known. */
  potential: number;
  /** Legacy counter kept for backwards-compatible jsonb normalization. */
  hits: number;
}

export interface YouthFogState {
  skills: Record<string, YouthSkillFog>;
  /** Legacy counter kept for backwards-compatible jsonb normalization. */
  fullMatches: number;
}

export function emptyYouthFog(): YouthFogState {
  return { skills: {}, fullMatches: 0 };
}

function allKeys(): string[] {
  return [...OUTFIELD_KEYS, ...GK_KEYS];
}

function flag(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return n >= 1 ? 1 : 0;
}

/**
 * Accept whatever the jsonb column holds (including null / legacy rows that
 * only have `revealedSkills` or a single `known`) and return a well-formed
 * state. A legacy `known` revealed both numbers, so it maps onto both flags;
 * a skill listed in `revealedSkills` is treated the same way.
 */
export function normalizeYouthFog(
  raw: unknown,
  revealedSkills?: readonly string[] | null,
): YouthFogState {
  const base = emptyYouthFog();
  const source = (raw ?? {}) as Partial<YouthFogState>;
  if (source.skills && typeof source.skills === 'object') {
    for (const [key, entry] of Object.entries(source.skills)) {
      const record = (entry ?? {}) as Partial<YouthSkillFog> & { known?: unknown };
      const legacy = flag(record.known);
      base.skills[key] = {
        current: flag(record.current) || legacy,
        potential: flag(record.potential) || legacy,
        hits: Math.max(0, Math.round(Number(record.hits) || 0)),
      };
    }
  }
  for (const key of revealedSkills ?? []) {
    if (!key) continue;
    base.skills[key] = { current: 1, potential: 1, hits: 0 };
  }
  base.fullMatches = Math.max(0, Math.round(Number(source.fullMatches) || 0));
  return base;
}

/** 1 = the manager knows the current level of this skill. */
export function fogCurrentKnown(fog: YouthFogState, key: string): number {
  return flag(fog.skills[key]?.current);
}

/** 1 = the manager knows the potential level of this skill. */
export function fogPotentialKnown(fog: YouthFogState, key: string): number {
  return flag(fog.skills[key]?.potential);
}

/** 0 = nothing is known about the skill, 1 = at least one of the two numbers is. */
export function fogKnown(fog: YouthFogState, key: string): number {
  return fogCurrentKnown(fog, key) || fogPotentialKnown(fog, key) ? 1 : 0;
}

/** Keys the manager knows at least one number for. */
export function revealedSkillKeys(fog: YouthFogState, keys?: readonly string[]): string[] {
  return (keys ?? allKeys()).filter((key) => fogKnown(fog, key) >= 1);
}

/** How many of the player's skills are known at all. */
export function fogAwareness(fog: YouthFogState, keys?: readonly string[]): number {
  return (keys ?? allKeys()).filter((key) => fogKnown(fog, key) >= 1).length;
}

function setFlags(
  fog: YouthFogState,
  key: string,
  patch: { current?: 1; potential?: 1 },
): { state: YouthFogState; revealed: boolean } {
  const entry = fog.skills[key] ?? { current: 0, potential: 0, hits: 0 };
  const next: YouthSkillFog = {
    current: patch.current ?? entry.current,
    potential: patch.potential ?? entry.potential,
    hits: entry.hits,
  };
  const revealed = next.current !== entry.current || next.potential !== entry.potential;
  if (!revealed) return { state: fog, revealed: false };
  return { state: { ...fog, skills: { ...fog.skills, [key]: next } }, revealed: true };
}

/** Reveal the current level of one skill (the boy was watched doing it). */
export function revealCurrent(
  fog: YouthFogState,
  key: string,
): { state: YouthFogState; revealed: boolean } {
  if (fogCurrentKnown(fog, key) >= 1) return { state: fog, revealed: false };
  return setFlags(fog, key, { current: 1 });
}

/** Reveal the potential level of one skill (the video review). */
export function revealPotential(
  fog: YouthFogState,
  key: string,
): { state: YouthFogState; revealed: boolean } {
  if (fogPotentialKnown(fog, key) >= 1) return { state: fog, revealed: false };
  return setFlags(fog, key, { potential: 1 });
}

/** Reveal both numbers at once, used when a player graduates. */
export function revealSkill(
  fog: YouthFogState,
  key: string,
): { state: YouthFogState; revealed: boolean } {
  return setFlags(fog, key, { current: 1, potential: 1 });
}

function revealSide(
  fog: YouthFogState,
  skill: string,
  side: YouthFogSide,
): { state: YouthFogState; revealed: YouthFogReveal | null } {
  const result = side === 'current' ? revealCurrent(fog, skill) : revealPotential(fog, skill);
  return {
    state: result.state,
    revealed: result.revealed ? { skill, side } : null,
  };
}

/** List every still-hidden (skill, side) entry across `keys`. */
export function unrevealedFogTargets(
  fog: YouthFogState,
  keys: readonly string[],
): YouthFogReveal[] {
  const targets: YouthFogReveal[] = [];
  for (const skill of keys) {
    if (fogCurrentKnown(fog, skill) < 1) {
      targets.push({ skill, side: 'current' });
    }
    if (fogPotentialKnown(fog, skill) < 1) {
      targets.push({ skill, side: 'potential' });
    }
  }
  return targets;
}

/** Reveal one random still-hidden (skill, current|potential) entry across `keys`. */
export function revealRandomFogTarget(
  fog: YouthFogState,
  keys: readonly string[],
  random: () => number = Math.random,
): { state: YouthFogState; revealed: YouthFogReveal | null } {
  const candidates = unrevealedFogTargets(fog, keys);
  if (candidates.length === 0) return { state: fog, revealed: null };
  const picked = candidates[Math.floor(random() * candidates.length) % candidates.length];
  return revealSide(fog, picked.skill, picked.side);
}

/**
 * Training channel for a slotted youth:
 * - Current known, potential hidden -> reveal potential of `skillKey`.
 * - Potential known, current hidden -> reveal current of `skillKey`.
 * - Neither known -> randomly reveal current or potential of `skillKey` (50/50).
 * - Both already known -> 1/4 chance to reveal one random unrevealed
 *   (skill, current|potential) across `keys`.
 */
export function applyTrainingFog(
  fog: YouthFogState,
  skillKey: string | null | undefined,
  keys?: readonly string[],
  random: () => number = Math.random,
): { state: YouthFogState; revealed: YouthFogReveal | null } {
  if (!skillKey) return { state: fog, revealed: null };

  const hasCurrent = fogCurrentKnown(fog, skillKey) >= 1;
  const hasPotential = fogPotentialKnown(fog, skillKey) >= 1;

  if (hasCurrent && !hasPotential) {
    return revealSide(fog, skillKey, 'potential');
  }
  if (!hasCurrent && hasPotential) {
    return revealSide(fog, skillKey, 'current');
  }
  if (!hasCurrent && !hasPotential) {
    const side: YouthFogSide = random() < 0.5 ? 'current' : 'potential';
    return revealSide(fog, skillKey, side);
  }

  // Both sides of the trained skill are already known: 1/4 spillover chance.
  if (random() >= YOUTH_TRAINING_SPILLOVER_CHANCE) {
    return { state: fog, revealed: null };
  }
  return revealRandomFogTarget(fog, keys ?? allKeys(), random);
}

/**
 * Pick a skill among `keys` whose current (default) or potential level is
 * still hidden, so an observation always buys new information.
 */
export function pickFogTarget(
  fog: YouthFogState,
  keys: readonly string[],
  random: () => number = Math.random,
  kind: YouthFogSide = 'current',
): string | null {
  const isKnown = kind === 'potential' ? fogPotentialKnown : fogCurrentKnown;
  const candidates = keys.filter((key) => isKnown(fog, key) < 1);
  if (candidates.length === 0) return null;
  return candidates[Math.floor(random() * candidates.length) % candidates.length];
}

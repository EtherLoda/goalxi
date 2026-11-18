import { OUTFIELD_KEYS, GK_KEYS } from '../constants/youth-keys.constants';

/**
 * RFC 0002 section 6.1 - the fog is a per-skill reveal, not a global flag.
 * A youth starts blank; the channels below reveal individual skills:
 *
 *   training   -> the current level of the skill that was trained (every N hits)
 *   matches    -> the current level of the mental pair (every N full matches)
 *   observation-> pay a point to look at one current level now
 *   review     -> pay two points for one potential level
 *   scouting   -> a call hands over two current levels and two potential levels
 *   promotion  -> everything (the payoff of graduating)
 *
 * Current and potential are tracked separately since 2026-11-18: a scout
 * may have seen the boy play (current) without knowing what he could become,
 * or the other way round. The UI shows a solid bar for a known current level
 * and a hollow bar for a known potential level, so the two must not share a
 * flag. Rows written before the split stored a single `known` and are
 * normalised to `current + potential` on read.
 *
 * Storage: one jsonb column on `youth_player` (youth_fog). Senior players
 * never carry fog - their `revealLevel` is 0 and the column stays empty.
 */

/** Physical pair revealed by a fitness test (blueprint 4.7). */
export const YOUTH_PHYSICAL_KEYS = ['pace', 'strength'] as const;

/** Mental pair narrowed by playing full matches (blueprint 4.7). */
export const YOUTH_MENTAL_KEYS = ['positioning', 'composure'] as const;

/** Training hits needed to reveal one skill. */
export const YOUTH_TRAINING_HITS_PER_REVEAL = 3;

/** Full 90-minute matches needed to reveal the mental pair. */
export const YOUTH_MATCHES_PER_MENTAL_REVEAL = 3;

/** Observation points granted per week (blueprint 6.1: 3/week). */
export const YOUTH_OBSERVATION_POINTS_PER_WEEK = 3;

/** Cost of one hands-on check (fitness test). */
export const YOUTH_OBSERVE_COST = 1;

/** Cost of a video review - reveals one potential level and the tier. */
export const YOUTH_REVIEW_COST = 2;

export interface YouthSkillFog {
  /** 1 = the current level is known. */
  current: number;
  /** 1 = the potential level is known. */
  potential: number;
  /** Training hits accumulated toward revealing the current level. */
  hits: number;
}

export interface YouthFogState {
  skills: Record<string, YouthSkillFog>;
  /** Full 90-minute matches played, drives the mental reveal. */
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
 * a skill listed in `revealedSkills` is treated the same way, so the RFC 0001
 * rows keep their meaning until the tick rewrites them.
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

function bump(fog: YouthFogState, key: string): { state: YouthFogState; changed: boolean } {
  const entry = fog.skills[key] ?? { current: 0, potential: 0, hits: 0 };
  if (entry.current >= 1) return { state: fog, changed: false };
  const hits = entry.hits + 1;
  const revealed = hits >= YOUTH_TRAINING_HITS_PER_REVEAL;
  const next: YouthFogState = {
    ...fog,
    skills: {
      ...fog.skills,
      [key]: {
        current: revealed ? 1 : 0,
        potential: entry.potential,
        hits: revealed ? 0 : hits,
      },
    },
  };
  return { state: next, changed: revealed };
}

/**
 * Training channel: every YOUTH_TRAINING_HITS_PER_REVEAL hits on the same
 * skill reveal its current level. Deterministic - the player watches it
 * happen, which is the point (P2: information as output).
 */
export function applyTrainingFog(
  fog: YouthFogState,
  skillKey: string | null | undefined,
): { state: YouthFogState; revealed: boolean } {
  if (!skillKey) return { state: fog, revealed: false };
  const result = bump(fog, skillKey);
  return { state: result.state, revealed: result.changed };
}

/**
 * Match channel: a full 90 minutes counts as one appearance. Every
 * YOUTH_MATCHES_PER_MENTAL_REVEAL appearances reveal the current level of
 * both mental skills.
 */
export function applyFullMatchFog(
  fog: YouthFogState,
  mentalKeys: readonly string[] = YOUTH_MENTAL_KEYS,
): { state: YouthFogState; revealed: string[] } {
  const fullMatches = fog.fullMatches + 1;
  let next: YouthFogState = { ...fog, fullMatches };
  if (fullMatches % YOUTH_MATCHES_PER_MENTAL_REVEAL !== 0) {
    return { state: next, revealed: [] };
  }
  const revealed: string[] = [];
  for (const key of mentalKeys) {
    if (fogCurrentKnown(next, key) >= 1) continue;
    next = revealCurrent(next, key).state;
    revealed.push(key);
  }
  return { state: next, revealed };
}

/**
 * Pick a skill among `keys` whose current (default) or potential level is
 * still hidden, so an observation always buys new information.
 */
export function pickFogTarget(
  fog: YouthFogState,
  keys: readonly string[],
  random: () => number = Math.random,
  kind: 'current' | 'potential' = 'current',
): string | null {
  const isKnown = kind === 'potential' ? fogPotentialKnown : fogCurrentKnown;
  const candidates = keys.filter((key) => isKnown(fog, key) < 1);
  if (candidates.length === 0) return null;
  return candidates[Math.floor(random() * candidates.length) % candidates.length];
}

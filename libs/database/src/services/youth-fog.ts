import { OUTFIELD_KEYS, GK_KEYS } from '../constants/youth-keys.constants';

/**
 * RFC 0002 section 6.1 - the fog is a per-skill reveal, not a global flag.
 * A youth starts blank; four channels reveal individual skills outright:
 *
 *   training   -> the skill that was trained (every N hits)
 *   matches    -> the mental pair (every N full matches)
 *   observation-> pay a point to look now (one skill: current + potential)
 *   promotion  -> everything (the payoff of graduating)
 *
 * 2026-11-18: a skill is no longer narrowed through +/-4 / +/-2 bands. Once
 * the manager knows a skill he sees two concrete numbers - the current level
 * and the potential level - so the state is binary: 0 unknown, 1 known.
 * Rows written under the old three-step model are normalised on read.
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

/** Cost of a video review - reveals the potential tier. */
export const YOUTH_REVIEW_COST = 2;

export interface YouthSkillFog {
  /** 0 unknown, 1 known (current and potential are both exact). */
  known: number;
  /** Training hits accumulated toward the next reveal. */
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

/** Legacy rows stored 0..3 confidence steps; anything above 0 is now known. */
function clampKnown(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return n >= 1 ? 1 : 0;
}

/**
 * Accept whatever the jsonb column holds (including null / legacy rows that
 * only have `revealedSkills`) and return a well-formed state. A skill listed
 * in `revealedSkills` is treated as known, so the RFC 0001 rows keep their
 * meaning until the tick rewrites them.
 */
export function normalizeYouthFog(
  raw: unknown,
  revealedSkills?: readonly string[] | null,
): YouthFogState {
  const base = emptyYouthFog();
  const source = (raw ?? {}) as Partial<YouthFogState>;
  if (source.skills && typeof source.skills === 'object') {
    for (const [key, entry] of Object.entries(source.skills)) {
      const record = (entry ?? {}) as Partial<YouthSkillFog>;
      base.skills[key] = {
        known: clampKnown(record.known),
        hits: Math.max(0, Math.round(Number(record.hits) || 0)),
      };
    }
  }
  for (const key of revealedSkills ?? []) {
    if (!key) continue;
    base.skills[key] = { known: 1, hits: 0 };
  }
  base.fullMatches = Math.max(0, Math.round(Number(source.fullMatches) || 0));
  return base;
}

/** 0 = hidden, 1 = the manager knows both the current and the potential level. */
export function fogKnown(fog: YouthFogState, key: string): number {
  return clampKnown(fog.skills[key]?.known);
}

/** Keys the manager can currently see exactly. */
export function revealedSkillKeys(fog: YouthFogState, keys?: readonly string[]): string[] {
  return (keys ?? allKeys()).filter((key) => fogKnown(fog, key) >= 1);
}

/** How many of the player's skills are known. */
export function fogAwareness(fog: YouthFogState, keys?: readonly string[]): number {
  return (keys ?? allKeys()).filter((key) => fogKnown(fog, key) >= 1).length;
}

function bump(fog: YouthFogState, key: string): { state: YouthFogState; changed: boolean } {
  const current = fog.skills[key] ?? { known: 0, hits: 0 };
  if (current.known >= 1) return { state: fog, changed: false };
  const hits = current.hits + 1;
  const revealed = hits >= YOUTH_TRAINING_HITS_PER_REVEAL;
  const next: YouthFogState = {
    ...fog,
    skills: {
      ...fog.skills,
      [key]: {
        known: revealed ? 1 : 0,
        hits: revealed ? 0 : hits,
      },
    },
  };
  return { state: next, changed: revealed };
}

/**
 * Training channel: every YOUTH_TRAINING_HITS_PER_REVEAL hits on the same
 * skill reveal it. Deterministic - the player watches it happen, which is
 * the point (P2: information as output).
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
 * YOUTH_MATCHES_PER_MENTAL_REVEAL appearances reveal both mental skills.
 */
export function applyFullMatchFog(
  fog: YouthFogState,
  mentalKeys: readonly string[] = YOUTH_MENTAL_KEYS,
): { state: YouthFogState; revealed: string[] } {
  const fullMatches = fog.fullMatches + 1;
  const state: YouthFogState = { ...fog, fullMatches };
  if (fullMatches % YOUTH_MATCHES_PER_MENTAL_REVEAL !== 0) {
    return { state, revealed: [] };
  }
  const revealed: string[] = [];
  let next = state;
  for (const key of mentalKeys) {
    const current = next.skills[key] ?? { known: 0, hits: 0 };
    if (current.known >= 1) continue;
    next = {
      ...next,
      skills: { ...next.skills, [key]: { known: 1, hits: 0 } },
    };
    revealed.push(key);
  }
  return { state: next, revealed };
}

/** Reveal one skill outright, used by an observation action. */
export function revealSkill(
  fog: YouthFogState,
  key: string,
): { state: YouthFogState; revealed: boolean } {
  const current = fog.skills[key] ?? { known: 0, hits: 0 };
  if (current.known >= 1) return { state: fog, revealed: false };
  return {
    state: { ...fog, skills: { ...fog.skills, [key]: { known: 1, hits: 0 } } },
    revealed: true,
  };
}

/**
 * Pick an unrevealed skill among `keys` (uniform random) so a fitness test
 * always buys new information instead of re-reading the same number.
 */
export function pickFogTarget(
  fog: YouthFogState,
  keys: readonly string[],
  random: () => number = Math.random,
): string | null {
  const candidates = keys.filter((key) => fogKnown(fog, key) < 1);
  if (candidates.length === 0) return null;
  return candidates[Math.floor(random() * candidates.length) % candidates.length];
}

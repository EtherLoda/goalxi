/**
 * roster-sort.ts — how the right-rail roster is ordered.
 *
 * Deliberately the SAME dimensions as the squad page (`squad-sort.ts`) rather
 * than a second, smaller vocabulary: "sort by pace" has to mean the same thing
 * everywhere, and those nineteen labels already exist under the `squad`
 * namespace. The old local menu's `name` option is gone with it — the shared
 * menu trades it for the thirteen skills, which is what the roster was missing.
 */

import {
  GOALKEEPER_SKILLS,
  OUTFIELD_SKILLS,
  readSkillPair,
  type SkillSpec,
} from "@/components/player/skill-groups";
import { type SquadSortKey } from "@/components/squad/squad-sort";
import type { Player } from "@/lib/api";

const SKILL_PREFIX = "skill:";

const SKILL_BY_KEY = new Map<string, SkillSpec>(
  [...OUTFIELD_SKILLS, ...GOALKEEPER_SKILLS].map((spec) => [spec.key, spec]),
);

/**
 * The skill behind a `skill:` sort key, or null for a roster-fact sort
 * (overall / age / stamina / form / experience / wage).
 */
export function sortedSkill(key: SquadSortKey): SkillSpec | null {
  if (!key.startsWith(SKILL_PREFIX)) return null;
  return SKILL_BY_KEY.get(key.slice(SKILL_PREFIX.length)) ?? null;
}

export function skillValue(player: Player, spec: SkillSpec): number {
  return readSkillPair(player.currentSkills, undefined, spec).current;
}

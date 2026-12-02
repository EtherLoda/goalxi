/**
 * scout-narrative.ts — small bilingual skill-label helpers, kept here
 * so ScoutCard and any future "show a 1-20 descriptor" UI can share
 * the same table.
 *
 * The narrative renderer itself was retired when the MVP scout
 * card stopped rendering prose — every skill is now a labelled bar
 * and the server's `buildNarrative` output is ignored by the web
 * frontend. The shared `Locale` type and `SKILL_LEVELS` /
 * `SKILL_KEY_LABELS` tables stay because they back the player page
 * descriptors and are easy to reuse later.
 */

import { SKILL_TIERS } from "./skill-tier";

export type Locale = "en" | "zh";

/**
 * 0-20 skill level descriptors derived from `SKILL_TIERS` so every screen
 * uses the exact same canonical tier copy.
 */
export const SKILL_LEVELS: Record<number, { zh: string; en: string }> =
  Object.fromEntries(
    SKILL_TIERS.map((t) => [t.level, { zh: t.zh, en: t.en }]),
  );

/**
 * Per-skill bilingual labels. Mirrors the `fieldLabels` table inside
 * `app/[locale]/training/page.tsx` — same copy, same casing. Keys
 * match the lowercased `PlayerSkills` property names.
 */
export const SKILL_KEY_LABELS: Record<string, { zh: string; en: string }> = {
  pace: { zh: "速度", en: "Pace" },
  strength: { zh: "力量", en: "Strength" },
  finishing: { zh: "射门", en: "Finishing" },
  passing: { zh: "传球", en: "Passing" },
  dribbling: { zh: "盘带", en: "Dribbling" },
  defending: { zh: "防守", en: "Defending" },
  positioning: { zh: "跑位", en: "Positioning" },
  composure: { zh: "冷静", en: "Composure" },
  freeKicks: { zh: "任意球", en: "Free Kicks" },
  penalties: { zh: "点球", en: "Penalties" },
  reflexes: { zh: "反应", en: "Reflexes" },
  handling: { zh: "扑救", en: "Handling" },
  aerial: { zh: "空中", en: "Aerial" },
};

/** Look up a 1-20 descriptor, clamped + case-insensitive. */
export function getSkillLevel(level: number, locale: Locale): string {
  const clamped = Math.max(1, Math.min(20, Math.round(level)));
  const entry = SKILL_LEVELS[clamped];
  return entry ? entry[locale] : String(clamped);
}

/** Look up a skill-key label, falling back to Title-case on miss. */
export function getSkillKeyLabel(key: string, locale: Locale): string {
  const entry =
    SKILL_KEY_LABELS[key] ??
    SKILL_KEY_LABELS[key.toLowerCase()] ??
    SKILL_KEY_LABELS[key.toUpperCase()];
  if (entry) return entry[locale];
  return key.charAt(0).toUpperCase() + key.slice(1);
}

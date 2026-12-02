import { SKILL_TIERS } from './skill-tier';

// Unified 0-8 condition levels (shared with SKILL_TIERS[0..8])
export const CONDITION_LEVELS: Record<number, { zh: string; en: string }> =
  Object.fromEntries(
    SKILL_TIERS.slice(0, 9).map((t) => [t.level, { zh: t.zh, en: t.en }]),
  );

export const STAMINA_LEVELS = CONDITION_LEVELS;
export const FORM_LEVELS = CONDITION_LEVELS;

// Skill level names (0-20) — derived from the single SKILL_TIERS source of truth
export const SKILL_LEVELS: Record<number, { zh: string; en: string }> =
  Object.fromEntries(
    SKILL_TIERS.map((t) => [t.level, { zh: t.zh, en: t.en }]),
  );

// Get stamina/form level text (0-8 scale)
export function getConditionText(
  value: number,
  locale: string,
): { level: number; text: string } {
  const clampedLevel = Math.max(0, Math.min(8, Math.round(value)));
  const texts = CONDITION_LEVELS[clampedLevel] || CONDITION_LEVELS[4];
  return { level: clampedLevel, text: locale === 'zh' ? texts.zh : texts.en };
}

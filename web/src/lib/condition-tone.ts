/**
 * condition-tone.ts — native 0–8 condition levels, labels, and colours.
 *
 * Stamina (`0.00–8.99`) and Form (`1.00–8.99`) live natively on the 9-point
 * scale in the database and match engine; the API floors them directly onto
 * `SKILL_TIERS[0..8]` (`0=无/None`, `1=糟糕/Terrible` … `8=优秀/Excellent`).
 * Squad averages may arrive as decimals in `0.0–8.0` and round to the nearest
 * tier on the same scale.
 */
import { getSkillTierLabel, type SkillTierLocale } from './skill-tier';

export type ConditionLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const CONDITION_LEVEL_MIN: ConditionLevel = 0;
export const CONDITION_LEVEL_MAX: ConditionLevel = 8;

export type ConditionToneBand = 'excellent' | 'good' | 'steady' | 'poor' | 'bad';
export type StaminaTier = ConditionToneBand;
export type FormTier = ConditionToneBand;

const TIER_TONE_CLASS: Record<ConditionToneBand, string> = {
  excellent: 'text-accent',
  good: 'text-signal-lime',
  steady: 'text-on-surface-variant',
  poor: 'text-signal-amber',
  bad: 'text-error',
};

/** Clamp & round any 0–8 integer or squad-average decimal into `0..8`. */
export function conditionLevel(value: number): ConditionLevel {
  if (!Number.isFinite(value)) return 4;
  const rounded = Math.round(value);
  if (rounded <= 0) return 0;
  if (rounded >= 8) return 8;
  return rounded as ConditionLevel;
}

/** Resolve the unified `SKILL_TIERS[0..8]` label for form or stamina. */
export function conditionLabel(
  value: number,
  locale: string = 'en',
): string {
  const lang: SkillTierLocale = locale === 'zh' ? 'zh' : 'en';
  return getSkillTierLabel(conditionLevel(value), lang);
}

/** Map a 0–8 condition level onto the five-step visual colour ramp. */
export function conditionToneBand(value: number): ConditionToneBand {
  const level = conditionLevel(value);
  if (level >= 8) return 'excellent';
  if (level >= 6) return 'good';
  if (level >= 4) return 'steady';
  if (level >= 3) return 'poor';
  return 'bad';
}

export function conditionToneClass(value: number): string {
  return TIER_TONE_CLASS[conditionToneBand(value)];
}

/** Scale a 0–8 condition level onto a compact N-dot/bar meter (default 5). */
export function conditionDots(value: number, maxDots: number = 5): number {
  const level = conditionLevel(value);
  if (level <= 0) return 0;
  return Math.max(1, Math.min(maxDots, Math.round((level / CONDITION_LEVEL_MAX) * maxDots)));
}

export function staminaTier(value: number): StaminaTier {
  return conditionToneBand(value);
}

export function staminaToneClass(value: number): string {
  return conditionToneClass(value);
}

export function formTier(value: number): FormTier {
  return conditionToneBand(value);
}

export function formToneClass(value: number): string {
  return conditionToneClass(value);
}

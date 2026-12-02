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

/** Four-step colour band for the 0–8 form dots (4 dots) and stamina battery. */
export type MeterColorBand = 'red' | 'orange' | 'yellow' | 'green';

/**
 * Convert a 0–8 form score onto a 0..4 half-step dot scale (2 points = 1 dot).
 * Example: form 5 -> 2.5 dots, form 6 -> 3 dots, form 8 -> 4 dots.
 */
export function formDotScore(value: number): number {
  if (!Number.isFinite(value)) return 2;
  const clamped = Math.max(CONDITION_LEVEL_MIN, Math.min(CONDITION_LEVEL_MAX, value));
  return Math.round(clamped) / 2;
}

/**
 * Map a 0..4 dot score onto its visual colour band:
 *  - <= 1 dot: red
 *  - <= 2 dots: orange
 *  - <= 3 dots: yellow
 *  - > 3 dots: green
 */
export function formDotColorBand(dots: number): MeterColorBand {
  if (dots <= 1) return 'red';
  if (dots <= 2) return 'orange';
  if (dots <= 3) return 'yellow';
  return 'green';
}

/** Convert a 0–8 stamina score onto a 0..1 battery fill ratio. */
export function staminaBatteryRatio(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  const clamped = Math.max(CONDITION_LEVEL_MIN, Math.min(CONDITION_LEVEL_MAX, value));
  return clamped / CONDITION_LEVEL_MAX;
}

/** Map a 0–8 stamina score onto the same 4-step red/orange/yellow/green band. */
export function staminaBatteryColorBand(value: number): MeterColorBand {
  return formDotColorBand(formDotScore(value));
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

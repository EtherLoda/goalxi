/**
 * condition-tone.ts — text bands for condition values.
 *
 * 体能 and 状态 are both stored 0–5.99. They are disclosed as five words, not
 * raw decimals: the exact value is engine state and reading it would let a
 * manager optimise around weekly noise instead of judging the squad. The two
 * scales share the same boundaries so a 3.0 always reads as the middle band.
 */
export function conditionToneClass(value: number, good: number, ok: number): string {
  if (value >= good) return 'text-primary';
  if (value >= ok) return 'text-tertiary';
  return 'text-error';
}

export type StaminaTier = 'excellent' | 'good' | 'steady' | 'poor' | 'bad';

/**
 * Stamina as a five-band word. `3.0` is the middle band, not a warning; the
 * exact number stays behind a tooltip where it is available but not primary.
 */
export function staminaTier(value: number): StaminaTier {
  if (value >= 4.6) return 'excellent';
  if (value >= 3.9) return 'good';
  if (value >= 3.0) return 'steady';
  if (value >= 2.4) return 'poor';
  return 'bad';
}

/** Five-band stamina colour, aligned with the five words above. */
export function staminaToneClass(value: number): string {
  switch (staminaTier(value)) {
    case 'excellent':
      return 'text-accent';
    case 'good':
      return 'text-signal-lime';
    case 'steady':
      return 'text-tertiary';
    case 'poor':
      return 'text-signal-amber';
    case 'bad':
      return 'text-error';
  }
}

export type FormTier = 'excellent' | 'good' | 'steady' | 'poor' | 'bad';

/**
 * Form is intentionally disclosed as one of five bands, never as the
 * underlying 0–5.99 number. The exact value is a hidden engine state —
 * exposing it would let a manager read the weekly noise and optimise
 * around the RNG instead of judging the squad.
 */
export function formTier(value: number): FormTier {
  if (value >= 4.6) return 'excellent';
  if (value >= 3.9) return 'good';
  if (value >= 3.0) return 'steady';
  if (value >= 2.4) return 'poor';
  return 'bad';
}


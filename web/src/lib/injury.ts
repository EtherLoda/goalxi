/**
 * Injury tier, read the same way everywhere.
 *
 * The simulator writes the tier under `data.injuryData.severity`; a few
 * older rows carried it at `data.severity`. Both are strings, and the
 * vocabulary changed once (the three-tier `minor`/`moderate`/`severe`
 * model folded into `mild`/`severe`), so historical payloads still speak
 * the old words.
 *
 * `mild` is the knock: the player gets treatment and plays on. `severe`
 * is the one that takes him off — with a substitution if the bench has
 * someone, otherwise a man down.
 */
export type InjuryTier = 'mild' | 'severe';

export function injurySeverityOf(
  data?: Record<string, unknown> | null,
): InjuryTier | null {
  const nested = (data?.injuryData as { severity?: unknown } | undefined)
    ?.severity;
  const raw = typeof nested === 'string' ? nested : data?.severity;

  if (typeof raw !== 'string') return null;
  if (raw === 'mild' || raw === 'severe') return raw;
  // Legacy vocabulary from before the 2026-08-06 merge.
  if (raw === 'minor') return 'mild';
  if (raw === 'moderate') return 'severe';
  return null;
}

/**
 * Base-3 match rating star decomposition.
 *
 * The engine's `power` / `sr` is an uncapped 0–20+ composite of position-weighted
 * skills, condition, and experience. Quantizing to 0.5 steps and carrying in
 * base 3 across three materials keeps every 0.5 increment distinguishable while
 * staying compact enough to fit under a pitch player marker:
 *
 *   - Silver  = 1.0  (0.5 half-star supported, 0..2.5)
 *   - Gold    = 3.0  (3 Silver = 1 Gold, 0..2)
 *   - Diamond = 9.0  (3 Gold = 1 Diamond, uncapped)
 *
 * Examples: 5.5 -> 1G 2.5S, 10.0 -> 1D 1S, 15.0 -> 1D 2G, 18.5 -> 2D 0.5S.
 */

export type StarMaterial = 'diamond' | 'gold' | 'silver';

export interface StarRatingBreakdown {
  /** Input quantized to the nearest 0.5 (minimum 0.5 for any played rating). */
  readonly quantized: number;
  /** Number of 9-point Diamond stars (uncapped). */
  readonly diamonds: number;
  /** Number of 3-point Gold stars (0–2). */
  readonly golds: number;
  /** Remaining Silver stars in 0.5 increments (0–2.5). */
  readonly silvers: number;
}

/**
 * Decompose an uncapped 0–20+ match rating into Diamond (9), Gold (3), and
 * half-stepped Silver (1 / 0.5) stars.
 */
export function decomposeStarRating(power: number): StarRatingBreakdown {
  const safe = Number.isFinite(power) ? Math.max(0, power) : 0;
  // Operate in integer half-units so modulo/division never drifts on binary floats.
  const halfUnits = Math.max(1, Math.round(safe * 2));
  const quantized = halfUnits / 2;
  const diamonds = Math.floor(halfUnits / 18);
  const remAfterDiamonds = halfUnits - diamonds * 18;
  const golds = Math.floor(remAfterDiamonds / 6);
  const silvers = (remAfterDiamonds - golds * 6) / 2;
  return { quantized, diamonds, golds, silvers };
}

/** Return the highest star material present in a breakdown. */
export function highestStarMaterial(breakdown: StarRatingBreakdown): StarMaterial {
  if (breakdown.diamonds > 0) return 'diamond';
  if (breakdown.golds > 0) return 'gold';
  return 'silver';
}

/**
 * Human-readable description of a star breakdown for `aria-label` / tooltips,
 * without exposing raw floating-point engine numbers.
 */
export function formatStarRatingText(
  breakdown: StarRatingBreakdown,
  locale: 'zh' | 'en' = 'zh',
): string {
  const parts: string[] = [];
  if (locale === 'en') {
    if (breakdown.diamonds > 0) parts.push(`${breakdown.diamonds} Diamond`);
    if (breakdown.golds > 0) parts.push(`${breakdown.golds} Gold`);
    if (breakdown.silvers > 0) parts.push(`${breakdown.silvers} Silver`);
    return parts.join(', ');
  }
  if (breakdown.diamonds > 0) parts.push(`${breakdown.diamonds}钻`);
  if (breakdown.golds > 0) parts.push(`${breakdown.golds}金`);
  if (breakdown.silvers > 0) parts.push(`${breakdown.silvers}银`);
  return parts.join(' ');
}

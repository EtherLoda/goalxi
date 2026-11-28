'use client';

import { useLocale } from 'next-intl';
import {
  decomposeStarRating,
  formatStarRatingText,
  type StarMaterial,
} from '@/lib/rating-grade';

export interface MatchRatingStarsProps {
  /** Engine rating (0–20+, uncapped). Null/undefined renders "—". */
  rating: number | null | undefined;
  /**
   * - `list`: match-log row stars (`22/19/16px`).
   * - `pitch`: compact cluster for match-pitch / tactics markers (`22/20/17px`).
   */
  variant?: 'list' | 'pitch';
  /** Accessible label prefix (e.g. "评级" / "Rating"). */
  label?: string;
  className?: string;
}

const STAR_SIZES: Record<'list' | 'pitch', Record<StarMaterial, number>> = {
  list: { diamond: 22, gold: 19, silver: 16 },
  pitch: { diamond: 22, gold: 20, silver: 17 },
};

// Flat 4-point concave silver nova (symmetric around x=16 for exact half-stars).
const SILVER_FULL_PATH =
  'M16,2.5 C17.5,11.5 20.5,14.5 29.5,16 C20.5,17.5 17.5,20.5 16,29.5 C14.5,20.5 11.5,17.5 2.5,16 C11.5,14.5 14.5,11.5 16,2.5 Z';
const SILVER_LEFT_PATH =
  'M16,2.5 C14.5,11.5 11.5,14.5 2.5,16 C11.5,17.5 14.5,20.5 16,29.5 Z';

// Flat 6-point duotone gold nova.
const GOLD_FULL_POINTS =
  '16,1.8 19.2,11.2 28.8,8.8 22.4,16 28.8,23.2 19.2,20.8 16,30.2 12.8,20.8 3.2,23.2 9.6,16 3.2,8.8 12.8,11.2';
const GOLD_LEFT_POINTS =
  '16,1.8 12.8,11.2 3.2,8.8 9.6,16 3.2,23.2 12.8,20.8 16,30.2';

// Flat 8-point prism diamond star.
const DIAMOND_BURST_POINTS =
  '16,1 19.6,9.2 28.4,7.6 24.4,15.6 30.8,20.8 21.8,22.2 20.6,30.8 16,25 11.4,30.8 10.2,22.2 1.2,20.8 7.6,15.6 3.6,7.6 12.4,9.2';

function FlatRatingStar({
  kind,
  half = false,
  size,
}: {
  kind: StarMaterial;
  half?: boolean;
  size: number;
}) {
  if (kind === 'silver') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d={SILVER_FULL_PATH}
          fill={half ? 'rgba(203, 213, 225, 0.16)' : '#94a3b8'}
        />
        <path d={SILVER_LEFT_PATH} fill="#e2e8f0" />
      </svg>
    );
  }

  if (kind === 'gold') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        aria-hidden="true"
        className="shrink-0"
      >
        <polygon points={GOLD_FULL_POINTS} fill="#f59e0b" />
        <polygon points={GOLD_LEFT_POINTS} fill="#fde047" />
        <circle cx={16} cy={16} r={3} fill="#fffbeb" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="shrink-0"
    >
      <polygon points={DIAMOND_BURST_POINTS} fill="#0284c7" opacity={0.35} />
      <polygon points="16,2 20,12 30,16 20,20 16,30 12,20 2,16 12,12" fill="#38bdf8" />
      <polygon points="16,2 12,12 2,16 16,16" fill="#bae6fd" />
      <polygon points="16,30 20,20 30,16 16,16" fill="#0ea5e9" />
      <polygon points="16,9.5 19.5,16 16,22.5 12.5,16" fill="#ffffff" />
    </svg>
  );
}

/**
 * Shared base-3 player match rating stars (`Silver = 1`, `Gold = 3`, `Diamond = 9`).
 *
 * Uses flat geometric stars (4-point silver nova, 6-point gold nova, flat prism
 * diamond) with compact spacing and no capsule or inter-tier dividers.
 */
export function MatchRatingStars({
  rating,
  variant = 'list',
  label,
  className = '',
}: MatchRatingStarsProps) {
  const locale = useLocale() === 'en' ? 'en' : 'zh';

  if (rating == null) {
    if (variant === 'pitch') {
      return (
        <span
          className={`mt-1 inline-flex items-center justify-center font-label text-xs leading-none text-outline ${className}`}
          aria-label={label ?? '—'}
        >
          —
        </span>
      );
    }
    return (
      <span
        className={`inline-flex h-6 shrink-0 items-center justify-end font-label text-kicker text-outline ${className}`}
        aria-label={label ?? '—'}
      >
        —
      </span>
    );
  }

  const breakdown = decomposeStarRating(rating);
  const sizes = STAR_SIZES[variant];
  const fullSilverCount = Math.floor(breakdown.silvers);
  const hasHalfSilver = breakdown.silvers - fullSilverCount >= 0.5;
  const starText = formatStarRatingText(breakdown, locale);
  const accessibleLabel = label ? `${label} · ${starText}` : starText;

  const stars = (
    <>
      {Array.from({ length: breakdown.diamonds }, (_, idx) => (
        <FlatRatingStar key={`d-${idx}`} kind="diamond" size={sizes.diamond} />
      ))}
      {Array.from({ length: breakdown.golds }, (_, idx) => (
        <FlatRatingStar key={`g-${idx}`} kind="gold" size={sizes.gold} />
      ))}
      {Array.from({ length: fullSilverCount }, (_, idx) => (
        <FlatRatingStar key={`s-${idx}`} kind="silver" size={sizes.silver} />
      ))}
      {hasHalfSilver && (
        <FlatRatingStar key="s-half" kind="silver" half size={sizes.silver} />
      )}
    </>
  );

  if (variant === 'pitch') {
    return (
      <span
        className={`mt-1 inline-flex items-center justify-center gap-[1px] drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] ${className}`}
        title={accessibleLabel}
        aria-label={accessibleLabel}
      >
        {stars}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-end gap-[2px] ${className}`}
      title={accessibleLabel}
      aria-label={accessibleLabel}
    >
      {stars}
    </span>
  );
}

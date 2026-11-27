'use client';

import { useId } from 'react';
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
   * - `pitch`: compact cluster for match-pitch markers (`22/20/17px` before 0.8x pitch scale).
   */
  variant?: 'list' | 'pitch';
  /** Accessible label prefix (e.g. "评级" / "Rating"). */
  label?: string;
  className?: string;
}

interface MaterialPalette {
  readonly light: string;
  readonly mid: string;
  readonly dark: string;
  readonly deep: string;
  readonly rim: string;
  readonly glow: string;
  readonly socketFill: string;
  readonly socketStroke: string;
}

const PALETTES: Record<StarMaterial, MaterialPalette> = {
  silver: {
    light: '#ffffff',
    mid: '#cbd5e1',
    dark: '#64748b',
    deep: '#1e293b',
    rim: 'rgba(226, 232, 240, 0.92)',
    glow: 'rgba(203, 213, 225, 0.30)',
    socketFill: 'rgba(226, 232, 240, 0.10)',
    socketStroke: 'rgba(226, 232, 240, 0.34)',
  },
  gold: {
    light: '#fef9c3',
    mid: '#fbbf24',
    dark: '#b45309',
    deep: '#78350f',
    rim: 'rgba(254, 240, 138, 0.88)',
    glow: 'rgba(251, 191, 36, 0.38)',
    socketFill: 'rgba(251, 191, 36, 0.10)',
    socketStroke: 'rgba(251, 191, 36, 0.32)',
  },
  diamond: {
    light: '#ffffff',
    mid: '#67e8f9',
    dark: '#0ea5e9',
    deep: '#9333ea',
    rim: 'rgba(165, 243, 252, 0.96)',
    glow: 'rgba(56, 189, 248, 0.50)',
    socketFill: 'rgba(103, 232, 249, 0.10)',
    socketStroke: 'rgba(103, 232, 249, 0.34)',
  },
};

const STAR_SIZES: Record<'list' | 'pitch', Record<StarMaterial, number>> = {
  list: { diamond: 22, gold: 19, silver: 16 },
  pitch: { diamond: 22, gold: 20, silver: 17 },
};

// 10-facet beveled 5-pointed star in a 32x32 viewBox; vertical symmetry axis at x=16
// so a half-star clip slices cleanly down the top ridge and bottom notch.
const CENTER: readonly [number, number] = [16, 16];
const OUTER: readonly (readonly [number, number])[] = [
  [16, 2],
  [29.31, 11.67],
  [24.23, 27.33],
  [7.77, 27.33],
  [2.69, 11.67],
];
const INNER: readonly (readonly [number, number])[] = [
  [19.29, 11.47],
  [21.33, 17.73],
  [16, 21.6],
  [10.67, 17.73],
  [12.71, 11.47],
];
const STAR_OUTLINE = OUTER.map(
  (p, k) => `${p[0]},${p[1]} ${INNER[k][0]},${INNER[k][1]}`,
).join(' ');

function facetColorsFor(p: MaterialPalette): readonly (readonly [string, string])[] {
  return [
    [p.light, p.mid],
    [p.mid, p.dark],
    [p.dark, p.deep],
    [p.deep, p.dark],
    [p.mid, p.light],
  ];
}

function TierOrnament({ kind, palette }: { kind: StarMaterial; palette: MaterialPalette }) {
  if (kind === 'silver') {
    return (
      <g opacity={0.55} stroke={palette.rim} strokeWidth={1.1} strokeLinecap="round">
        <line x1={7.5} y1={7.5} x2={10.2} y2={10.2} />
        <line x1={24.5} y1={7.5} x2={21.8} y2={10.2} />
        <line x1={7.5} y1={24.5} x2={10.2} y2={21.8} />
        <line x1={24.5} y1={24.5} x2={21.8} y2={21.8} />
      </g>
    );
  }
  if (kind === 'gold') {
    return (
      <g opacity={0.8}>
        <circle
          cx={16}
          cy={16}
          r={11.5}
          fill="none"
          stroke={palette.mid}
          strokeWidth={0.8}
          strokeOpacity={0.45}
        />
        <path
          d="M16 0.5 L17.3 10.5 L16 12 L14.7 10.5 Z M16 31.5 L17.3 21.5 L16 20 L14.7 21.5 Z M0.5 16 L10.5 14.7 L12 16 L10.5 17.3 Z M31.5 16 L21.5 14.7 L20 16 L21.5 17.3 Z"
          fill={palette.light}
          opacity={0.5}
        />
      </g>
    );
  }
  return (
    <g>
      <polygon
        points="16,1.2 26.5,5.5 30.8,16 26.5,26.5 16,30.8 5.5,26.5 1.2,16 5.5,5.5"
        fill="none"
        stroke={palette.mid}
        strokeWidth={0.95}
        strokeOpacity={0.55}
      />
      <path
        d="M5.2 2.8 L5.9 5.0 L8.1 5.7 L5.9 6.4 L5.2 8.6 L4.5 6.4 L2.3 5.7 L4.5 5.0 Z"
        fill="#ffffff"
        opacity={0.92}
      />
      <path
        d="M26.8 23.2 L27.3 24.7 L28.8 25.2 L27.3 25.7 L26.8 27.2 L26.3 25.7 L24.8 25.2 L26.3 24.7 Z"
        fill="#a5f3fc"
        opacity={0.88}
      />
    </g>
  );
}

function SculptedStar({
  kind,
  half = false,
  size,
  idSuffix,
}: {
  kind: StarMaterial;
  half?: boolean;
  size: number;
  idSuffix: string;
}) {
  const palette = PALETTES[kind];
  const facets = facetColorsFor(palette);
  const clipId = `rating-half-${idSuffix}`;
  const coreGradId = `rating-dia-${idSuffix}`;

  const starBody = (
    <g>
      <TierOrnament kind={kind} palette={palette} />
      {OUTER.map((currO, k) => {
        const prevI = INNER[(k + 4) % 5];
        const currI = INNER[k];
        const [cL, cR] = facets[k];
        return (
          <g key={k}>
            <polygon
              points={`${CENTER[0]},${CENTER[1]} ${prevI[0]},${prevI[1]} ${currO[0]},${currO[1]}`}
              fill={cL}
            />
            <polygon
              points={`${CENTER[0]},${CENTER[1]} ${currO[0]},${currO[1]} ${currI[0]},${currI[1]}`}
              fill={cR}
            />
          </g>
        );
      })}
      <polygon
        points={STAR_OUTLINE}
        fill="none"
        stroke={palette.rim}
        strokeWidth={1.15}
        strokeLinejoin="round"
      />
      {kind === 'diamond' ? (
        <polygon
          points="16,10.2 20.2,16 16,21.8 11.8,16"
          fill={`url(#${coreGradId})`}
          stroke="rgba(255,255,255,0.82)"
          strokeWidth={0.65}
        />
      ) : (
        <circle
          cx={16}
          cy={16}
          r={kind === 'gold' ? 2.2 : 1.6}
          fill={palette.light}
          opacity={kind === 'gold' ? 0.55 : 0.4}
        />
      )}
    </g>
  );

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="shrink-0 overflow-visible"
      style={{ filter: `drop-shadow(0 0 4px ${palette.glow})` }}
    >
      {(kind === 'diamond' || half) && (
        <defs>
          {kind === 'diamond' && (
            <linearGradient id={coreGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="50%" stopColor="#67e8f9" />
              <stop offset="100%" stopColor="#c084fc" />
            </linearGradient>
          )}
          {half && (
            <clipPath id={clipId}>
              <rect x={0} y={0} width={16} height={32} />
            </clipPath>
          )}
        </defs>
      )}
      {half ? (
        <>
          <polygon
            points={STAR_OUTLINE}
            fill={palette.socketFill}
            stroke={palette.socketStroke}
            strokeWidth={1.35}
            strokeLinejoin="round"
          />
          <g clipPath={`url(#${clipId})`}>{starBody}</g>
          <line
            x1={16}
            y1={2.2}
            x2={16}
            y2={21.4}
            stroke={palette.rim}
            strokeWidth={0.95}
            opacity={0.85}
          />
        </>
      ) : (
        starBody
      )}
    </svg>
  );
}

/**
 * Shared base-3 player match rating stars (`Silver = 1`, `Gold = 3`, `Diamond = 9`).
 *
 * Keeps stars compact with no inter-tier dividers so both match-log rows and
 * scaled match-pitch player markers render cleanly without wrapping or clipping.
 */
export function MatchRatingStars({
  rating,
  variant = 'list',
  label,
  className = '',
}: MatchRatingStarsProps) {
  const uid = useId();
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
        <SculptedStar
          key={`d-${idx}`}
          kind="diamond"
          size={sizes.diamond}
          idSuffix={`${uid}-d-${idx}`}
        />
      ))}
      {Array.from({ length: breakdown.golds }, (_, idx) => (
        <SculptedStar
          key={`g-${idx}`}
          kind="gold"
          size={sizes.gold}
          idSuffix={`${uid}-g-${idx}`}
        />
      ))}
      {Array.from({ length: fullSilverCount }, (_, idx) => (
        <SculptedStar
          key={`s-${idx}`}
          kind="silver"
          size={sizes.silver}
          idSuffix={`${uid}-s-${idx}`}
        />
      ))}
      {hasHalfSilver && (
        <SculptedStar
          key="s-half"
          kind="silver"
          half
          size={sizes.silver}
          idSuffix={`${uid}-s-half`}
        />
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

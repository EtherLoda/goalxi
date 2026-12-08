/**
 * MatchPitchSurface.tsx — shared geometry, direction header, and FIFA-ratio
 * (105:68) pitch markings used across all reads of the match stage.
 *
 * Single source of truth for the stage viewport height:
 *   header (`PITCH_HEADER_HEIGHT_CLASS`) + edge-to-edge 105:68 pitch (`PITCH_ASPECT_CLASS`).
 *
 * - `MatchPitch` renders `PitchDirectionHeader` above the full-width 105:68
 *   striped turf for `lineup`, `rating`, and `grid` (阵容评级), with the centre
 *   dominance legend shown only in `grid`.
 * - `MatchOverview` mounts `MatchStageHeightSizer` so the overview poster
 *   occupies the exact same pixel height and switching between all four tabs
 *   never shifts the page.
 */

'use client';

import { useTranslations } from 'next-intl';

export const PITCH_HEADER_HEIGHT_CLASS = 'h-9';
export const PITCH_ASPECT_CLASS = 'aspect-[105/68]';
export const PITCH_TURF_BACKGROUND =
  'repeating-linear-gradient(90deg, #0a1a11 0 10%, #0d2016 10% 20%)';

const HOME = 'var(--color-primary)';
const AWAY = 'var(--color-secondary)';

interface PitchDirectionHeaderProps {
  homeTeamName?: string;
  awayTeamName?: string;
  /** Show the centre home/away dominance gradient legend (阵容评级 mode). */
  showLegend?: boolean;
}

export function PitchDirectionHeader({
  homeTeamName,
  awayTeamName,
  showLegend = false,
}: PitchDirectionHeaderProps) {
  const t = useTranslations('matches.live');
  const tZone = useTranslations('matches.zone');
  const home = homeTeamName ?? t('home');
  const away = awayTeamName ?? t('away');

  return (
    <div
      className={`grid ${PITCH_HEADER_HEIGHT_CLASS} shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b border-white/10 bg-[#07130c] px-3 text-[11px] leading-none text-on-surface sm:px-4`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ background: HOME }}
        />
        <span className="truncate font-bold">{home}</span>
        <span className="hidden shrink-0 whitespace-nowrap text-on-surface/50 sm:inline">
          {tZone('attackDirection')} →
        </span>
      </div>

      {showLegend ? (
        <div
          className="flex items-center gap-2 whitespace-nowrap text-on-surface/60"
          data-testid="pitch-stats-legend"
        >
          <span>{tZone('homeDominates')}</span>
          <span
            aria-hidden
            className="h-1.5 w-12 rounded-full sm:w-24"
            style={{
              background: `linear-gradient(90deg, ${HOME}, color-mix(in srgb, ${HOME} 15%, transparent), rgba(255,255,255,0.08), color-mix(in srgb, ${AWAY} 15%, transparent), ${AWAY})`,
            }}
          />
          <span>{tZone('awayDominates')}</span>
        </div>
      ) : (
        <div aria-hidden />
      )}

      <div className="flex min-w-0 items-center justify-end gap-1.5">
        <span className="hidden shrink-0 whitespace-nowrap text-on-surface/50 sm:inline">
          ← {tZone('attackDirection')}
        </span>
        <span className="truncate font-bold">{away}</span>
        <span
          aria-hidden
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ background: AWAY }}
        />
      </div>
    </div>
  );
}

/**
 * FIFA 105:68 pitch markings drawn at `z-10`:
 * - In `grid` mode: sits above the zone tints (auto z) and below zone text (`z-20`).
 * - In `lineup` / `rating` mode: sits above the turf stripes and below player markers (`z-20`).
 */
export function PitchMarkings() {
  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 h-full w-full"
      viewBox="0 0 105 68"
      preserveAspectRatio="none"
    >
      <g
        fill="none"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      >
        <line x1={52.5} y1={0} x2={52.5} y2={68} vectorEffect="non-scaling-stroke" />
        <circle cx={52.5} cy={34} r={9.15} vectorEffect="non-scaling-stroke" />
        <rect x={0} y={13.85} width={16.5} height={40.3} vectorEffect="non-scaling-stroke" />
        <rect x={88.5} y={13.85} width={16.5} height={40.3} vectorEffect="non-scaling-stroke" />
        <rect x={0} y={24.84} width={5.5} height={18.32} vectorEffect="non-scaling-stroke" />
        <rect x={99.5} y={24.84} width={5.5} height={18.32} vectorEffect="non-scaling-stroke" />
        <path d="M16.5 26.69 A9.15 9.15 0 0 1 16.5 41.31" vectorEffect="non-scaling-stroke" />
        <path d="M88.5 26.69 A9.15 9.15 0 0 0 88.5 41.31" vectorEffect="non-scaling-stroke" />
      </g>
      <circle cx={52.5} cy={34} r={0.5} fill="rgba(255,255,255,0.14)" />
    </svg>
  );
}

/**
 * Invisible structural sizer reproducing `PitchDirectionHeader` + `105:68` pitch
 * height at any container width. Used by `MatchOverview` so all four stage tabs
 * share identical geometry.
 */
export function MatchStageHeightSizer() {
  return (
    <div aria-hidden className="pointer-events-none select-none">
      <div className={PITCH_HEADER_HEIGHT_CLASS} />
      <div className={`w-full ${PITCH_ASPECT_CLASS}`} />
    </div>
  );
}

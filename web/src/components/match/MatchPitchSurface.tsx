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
/** Auto-darkening scrim under the 3×3 heat map so zone tints stay high-contrast. */
export const PITCH_GRID_SCRIM_CLASS = 'bg-[#04100a]/35';

/**
 * Shared turf backdrop matching the tactics editor's `PitchField` layers:
 * - Emerald-teal `--color-pitch-*` gradient over `bg-ink-750`
 * - 10 equal alternating mowing bands (5 per half, meeting on the halfway line)
 * - Soft radial vignette pulling focus toward the centre of the pitch
 */
export function PitchTurfBackdrop() {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-pitch-deep/50 via-pitch-mid/35 to-pitch-dark/55"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.55] bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.028)_0%,rgba(255,255,255,0.028)_10%,rgba(0,0,0,0.10)_10%,rgba(0,0,0,0.10)_20%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(0,0,0,0.35)_100%)]"
      />
    </>
  );
}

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
 * - In `pitch` (`lineup` / `rating`) mode: bold crisp white lines (`2.2px`,
 *   `0.42` opacity) matching the tactics board's full linework (outer
 *   touchline/goal-line frame, halfway line, centre circle/spot, penalty &
 *   goal areas, penalty spots, penalty arcs, and all four corner arcs).
 * - In `grid` mode: softer, thinner lines (`1.5px`, `0.16` opacity) above the
 *   zone tints (auto z) and below zone numbers (`z-20`).
 */
export function PitchMarkings({ tone = 'pitch' }: { tone?: 'pitch' | 'grid' }) {
  const isGrid = tone === 'grid';
  const stroke = isGrid ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.42)';
  const subStroke = isGrid ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.32)';
  const spotFill = isGrid ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.48)';
  const strokeWidth = isGrid ? 1.5 : 2.2;
  const subStrokeWidth = isGrid ? 1.2 : 1.7;

  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 h-full w-full"
      viewBox="0 0 105 68"
      preserveAspectRatio="none"
    >
      {/* Primary markings: touchlines, halfway line, centre circle, penalty boxes */}
      <g
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        vectorEffect="non-scaling-stroke"
      >
        {/* Outer touchline & goal-line boundary */}
        <rect x={2} y={2} width={101} height={64} vectorEffect="non-scaling-stroke" />
        {/* Halfway line */}
        <line x1={52.5} y1={2} x2={52.5} y2={66} vectorEffect="non-scaling-stroke" />
        {/* Centre circle */}
        <circle cx={52.5} cy={34} r={9.15} vectorEffect="non-scaling-stroke" />
        {/* Penalty areas */}
        <rect x={2} y={13.84} width={16.5} height={40.32} vectorEffect="non-scaling-stroke" />
        <rect x={86.5} y={13.84} width={16.5} height={40.32} vectorEffect="non-scaling-stroke" />
      </g>

      {/* Secondary markings: goal areas, penalty arcs, and four corner arcs */}
      <g
        fill="none"
        stroke={subStroke}
        strokeWidth={subStrokeWidth}
        vectorEffect="non-scaling-stroke"
      >
        {/* Goal areas (6-yard boxes) */}
        <rect x={2} y={24.84} width={5.5} height={18.32} vectorEffect="non-scaling-stroke" />
        <rect x={97.5} y={24.84} width={5.5} height={18.32} vectorEffect="non-scaling-stroke" />
        {/* Penalty arcs (D) */}
        <path d="M18.5 26.69 A9.15 9.15 0 0 1 18.5 41.31" vectorEffect="non-scaling-stroke" />
        <path d="M86.5 26.69 A9.15 9.15 0 0 0 86.5 41.31" vectorEffect="non-scaling-stroke" />
        {/* Corner arcs */}
        <path d="M2 4.2 A2.2 2.2 0 0 0 4.2 2" vectorEffect="non-scaling-stroke" />
        <path d="M103 4.2 A2.2 2.2 0 0 1 100.8 2" vectorEffect="non-scaling-stroke" />
        <path d="M2 63.8 A2.2 2.2 0 0 1 4.2 66" vectorEffect="non-scaling-stroke" />
        <path d="M103 63.8 A2.2 2.2 0 0 0 100.8 66" vectorEffect="non-scaling-stroke" />
      </g>

      {/* Centre spot & penalty spots */}
      <circle cx={52.5} cy={34} r={0.65} fill={spotFill} />
      <circle cx={13} cy={34} r={0.55} fill={spotFill} />
      <circle cx={92} cy={34} r={0.55} fill={spotFill} />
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

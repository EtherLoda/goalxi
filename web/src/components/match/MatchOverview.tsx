'use client';

/**
 * MatchOverview — the "概览" read of the match stage.
 *
 * The three existing reads (lineup / rating / grid) all describe the eleven on
 * the pitch. This one describes the *occasion*: the ground the fixture is
 * played at, with both clubs' crests and names laid over it. It replaces the
 * pitch inside the same stage frame, so it uses `MatchStageHeightSizer` to book
 * the exact same box the pitch occupies and switching tabs cannot reflow the page.
 *
 * The art comes from `STADIUM_LEVEL_ART` — the same five tier renders the
 * club's stadium page uses — picked by the venue row's `level`. The renders
 * are bright daylight art, so the crests sit on a bottom scrim rather than
 * straight on the picture.
 */

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { STADIUM_LEVEL_ART } from '@/components/club/StadiumStage';
import { MatchStageHeightSizer } from './MatchPitchSurface';
import { TeamCrest } from './TeamCrest';

export interface MatchOverviewProps {
  homeTeamName: string;
  awayTeamName: string;
  homeTeamLogo?: string | null;
  awayTeamLogo?: string | null;
  /** `null` when the fixture has no result yet — the centre shows VS instead. */
  homeScore?: number | null;
  awayScore?: number | null;
  /** Venue stadium row id; its `level` picks the render. */
  stadiumId?: number | null;
  /** Venue name, used until the stadium row resolves (or when there is none). */
  venue?: string | null;
}

/**
 * The ground the fixture is played at, resolved from the stadium row.
 *
 * Keyed by id instead of cleared in the effect: a stale payload from a
 * previous ground simply fails the key check on the next render, which is the
 * same pattern `TacticalMatchDetail` uses for the weather forecast.
 */
interface Ground {
  id: number;
  level: number;
  name: string;
}

export function MatchOverview({
  homeTeamName,
  awayTeamName,
  homeTeamLogo,
  awayTeamLogo,
  homeScore,
  awayScore,
  stadiumId,
  venue,
}: MatchOverviewProps) {
  const [ground, setGround] = useState<Ground | null>(null);

  useEffect(() => {
    if (!stadiumId) return;
    let cancelled = false;
    api.stadium
      .getSummaryById(stadiumId)
      .then((summary) => {
        if (cancelled || !summary) return;
        setGround({ id: stadiumId, level: summary.level, name: summary.name });
      })
      .catch(() => {
        // Decorative only — the panel falls back to the tier-1 render.
      });
    return () => {
      cancelled = true;
    };
  }, [stadiumId]);

  const resolved = stadiumId && ground?.id === stadiumId ? ground : null;
  // Tier 1 is the base bowl and renders in the same camera as the rest, so an
  // unresolved ground still shows a stadium instead of an empty box.
  const art = STADIUM_LEVEL_ART[resolved?.level ?? 1] ?? STADIUM_LEVEL_ART[1];
  const venueName = resolved?.name ?? venue ?? null;
  const hasScore =
    typeof homeScore === 'number' && typeof awayScore === 'number';

  return (
    <div
      data-match-overview
      className="relative w-full overflow-hidden bg-ink-900"
    >
      {/* Keeps the overview poster locked to the exact height of MatchPitch
          (direction header + edge-to-edge 105:68 pitch) across every width. */}
      <MatchStageHeightSizer />

      {/* Bundled WebP art at its drawn size — same reasoning as
          `StadiumStage`: the optimizer would only re-encode it.
          `object-contain`, not `cover`: cropping the stadium render cuts the
          near stand off and turns the ground into a wall of turf. The art
          carries its own dark backdrop, so letterboxing blends in cleanly. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={art.src}
        alt=""
        aria-hidden
        decoding="async"
        className="absolute inset-0 h-full w-full object-contain object-center p-[3%]"
      />

      {/* Scrim — the renders are bright daylight art and the readout is light
          type. Weighted to the bottom, where the crests and names sit. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(to top, color-mix(in srgb, var(--color-ink-1000) 94%, transparent) 0%, color-mix(in srgb, var(--color-ink-1000) 62%, transparent) 34%, color-mix(in srgb, var(--color-ink-1000) 8%, transparent) 68%, color-mix(in srgb, var(--color-ink-1000) 30%, transparent) 100%)',
        }}
      />

      <div className="absolute inset-0 flex flex-col justify-end p-4 sm:p-5">
        {/* Flex, not a 1fr | auto | 1fr grid: the centre column has to hold the
            scoreline at its natural width. In the grid version the auto column
            collapsed to the smallest thing that fit and the score broke into
            one digit per line. */}
        <div className="flex items-end gap-2 sm:gap-5">
          {/* Home */}
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <TeamCrest name={homeTeamName} logo={homeTeamLogo} tone="home" size={52} />
            <span className="min-w-0 truncate font-headline text-sm font-black text-on-surface sm:text-lg">
              {homeTeamName}
            </span>
          </div>

          {/* Score (or VS before kickoff) + the ground it is played on */}
          <div className="flex shrink-0 flex-col items-center pb-0.5">
            {hasScore ? (
              <div className="whitespace-nowrap font-headline text-xl font-black leading-none tabular-nums text-on-surface sm:text-3xl">
                {homeScore}
                <span className="px-1.5 text-on-surface/35">–</span>
                {awayScore}
              </div>
            ) : (
              <div className="whitespace-nowrap font-headline text-sm font-black uppercase tracking-[0.3em] text-on-surface/70">
                VS
              </div>
            )}
            {venueName && (
              <div className="mt-1.5 max-w-[9rem] truncate whitespace-nowrap text-[10px] font-black uppercase tracking-[0.24em] text-on-surface/55 sm:max-w-[14rem]">
                {venueName}
              </div>
            )}
          </div>

          {/* Away */}
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:gap-3">
            <span className="min-w-0 truncate text-right font-headline text-sm font-black text-on-surface sm:text-lg">
              {awayTeamName}
            </span>
            <TeamCrest name={awayTeamName} logo={awayTeamLogo} tone="away" size={52} />
          </div>
        </div>
      </div>
    </div>
  );
}

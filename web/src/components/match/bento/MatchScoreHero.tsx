/**
 * MatchScoreHero.tsx — bento-grade score header for the match page.
 *
 * Replaces the two-row header (back button + title / score chip /
 * connected dot) plus the floating "LIVE • 67'" pill that the live
 * page used to render above the timeline. The bento puts both into
 * one tall strip so the reader sees the most important state
 * (who's winning, what minute, is the socket alive) in a single
 * glance.
 *
 * Visual contract:
 *   - Resting state: large 3-line score chip on the right, big team
 *     names, subtle connection dot on the left.
 *   - "FT" overlay when the match finishes — matches the existing
 *     `t('fullTimeTitle')` so live + report reuse the same copy.
 *   - Status dot color follows the existing convention: green when
 *     WS is connected, amber otherwise (no new tokens introduced).
 *
 * Relies on the existing `useTranslations('matches.live')` scope for
 * status copy. Other bento cells use their own translations; this
 * one reuses the live chrome keys so live and report stay in sync.
 */

'use client';

import { AppIcon } from "@/components/icons/AppIcon";
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { useRailCardOptional } from '../rail-card-context';

export interface MatchScoreHeroProps {
  locale: string;
  matchId: number | string;
  homeTeamName: string;
  awayTeamName: string;
  /**
   * Team ids, so clicking either name can open that club's card in the rail.
   * Optional: the hero is also rendered where no card context exists, and a
   * name is a plain label then.
   */
  homeTeamId?: number | string | null;
  awayTeamId?: number | string | null;
  homeScore: number | null;
  awayScore: number | null;
  currentMinute: number;
  isComplete: boolean;
  /** True when the WS was previously connected and is now trying to reconnect. */
  isReconnecting?: boolean;
  /** Always true in report mode (no WS involved). Defaults to false. */
  isConnected?: boolean;
  /**
   * Static status for a match with no live minute: a scheduled fixture
   * shows its kickoff time, a cancelled one shows "Cancelled". When set,
   * the pill drops the WS chrome (pulse, LIVE / CONNECTING caption) and
   * renders this label in the neutral tone instead.
   *
   * Without it a pre-match report page rendered "90' CONNECTING…" — there
   * is no socket to connect to and 90 is not a meaningful minute.
   */
  statusLabel?: string;
  /** Secondary caption under a `statusLabel` (e.g. "Kickoff"). */
  statusHint?: string;
}

export function MatchScoreHero({
  locale,
  matchId,
  homeTeamName,
  awayTeamName,
  homeTeamId,
  awayTeamId,
  homeScore,
  awayScore,
  currentMinute,
  isComplete,
  isReconnecting = false,
  isConnected = false,
  statusLabel,
  statusHint,
}: MatchScoreHeroProps) {
  const t = useTranslations('matches.live');
  // Both names open the club card in the rail when the page has one (the
  // match pages do). Without a provider they stay plain labels.
  const railCard = useRailCardOptional();
  const openTeamCard = (teamId?: number | string | null) => {
    const num = teamId != null ? Number(teamId) : NaN;
    if (!Number.isInteger(num) || num <= 0 || !railCard) return undefined;
    return () => railCard.openTeam(num);
  };
  const homeOpen = openTeamCard(homeTeamId);
  const awayOpen = openTeamCard(awayTeamId);
  // Pre-match / cancelled: no socket, no live minute — the caller owns the
  // label, and the pill is chrome-free.
  const isStatic = statusLabel != null;
  const hasScore = typeof homeScore === 'number' && typeof awayScore === 'number';
  const pillTone =
    isStatic || isComplete
      ? 'bg-surface-container border border-outline-variant/40 text-on-surface-variant'
      : isConnected
        ? 'bg-primary/10 text-primary border border-primary/20'
        : 'bg-signal-amber/10 text-signal-amber border border-signal-amber/30';
  const dotTone =
    isStatic || isComplete
      ? 'bg-on-surface-variant'
      : isConnected
        ? 'bg-primary animate-pulse'
        : 'bg-signal-amber animate-pulse';
  const pillValue = statusLabel ?? (isComplete ? 'FT' : `${currentMinute}'`);
  const pillCaption = isStatic
    ? statusHint
    : isComplete
      ? undefined
      : isConnected
        ? t('liveTag')
        : isReconnecting
          ? t('reconnecting')
          : t('connecting');
  return (
    <GlassPanel size="md" className="flex items-center gap-5">
      {/* Back button — kept as a small chip, not a big square */}
      <Link
        href={`/${locale}/matches`}
        aria-label={t('backToMatches')}
        className="flex items-center justify-center w-10 h-10 rounded-xl bg-surface-container border border-outline-variant/30 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-all"
        data-testid="match-back-link"
      >
        <AppIcon name="arrow_back" className="text-[18px]" />
      </Link>

      {/* Team strip — home on the left, away on the right, score in the
          middle. Each side is a flexed column so the team names + the
          secondary "Home"/"Away" label stay aligned with the big score. */}
      <div className="flex-1 min-w-0 grid grid-cols-[1fr_auto_1fr] items-center gap-4">
        <div className="min-w-0 text-right">
          {homeOpen ? (
            <button
              type="button"
              onClick={homeOpen}
              title={t('openTeamCard')}
              data-testid="match-home-name"
              className="block w-full truncate rounded-md text-right font-headline font-black text-2xl md:text-3xl text-on-surface transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              {homeTeamName}
            </button>
          ) : (
            <div
              className="font-headline font-black text-2xl md:text-3xl text-on-surface truncate"
              data-testid="match-home-name"
            >
              {homeTeamName}
            </div>
          )}
          <div className="text-kicker font-bold uppercase tracking-widest text-on-surface-variant font-headline mt-0.5">
            {t('home')}
          </div>
        </div>

        {/* Before kickoff there is no scoreline to show — a 0 · 0 reads as a
            result that has already happened. The slot keeps its width so the
            names still sit either side of the same centre. */}
        {hasScore ? (
          <div className="flex items-baseline gap-2 px-4">
            <span
              className="font-headline font-black text-5xl md:text-6xl tabular-nums text-primary leading-none"
              data-testid="match-home-score"
            >
              {homeScore}
            </span>
            <span className="font-headline text-2xl md:text-3xl text-on-surface-variant">·</span>
            <span
              className="font-headline font-black text-5xl md:text-6xl tabular-nums text-secondary leading-none"
              data-testid="match-away-score"
            >
              {awayScore}
            </span>
          </div>
        ) : (
          <div
            className="px-4 font-headline font-black text-3xl md:text-4xl uppercase tracking-[0.15em] text-on-surface-variant/70 leading-none"
            data-testid="match-vs"
          >
            VS
          </div>
        )}

        <div className="min-w-0 text-left">
          {awayOpen ? (
            <button
              type="button"
              onClick={awayOpen}
              title={t('openTeamCard')}
              data-testid="match-away-name"
              className="block w-full truncate rounded-md text-left font-headline font-black text-2xl md:text-3xl text-on-surface transition-colors hover:text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary/50"
            >
              {awayTeamName}
            </button>
          ) : (
            <div
              className="font-headline font-black text-2xl md:text-3xl text-on-surface truncate"
              data-testid="match-away-name"
            >
              {awayTeamName}
            </div>
          )}
          <div className="text-kicker font-bold uppercase tracking-widest text-on-surface-variant font-headline mt-0.5">
            {t('away')}
          </div>
        </div>
      </div>

      {/* Minute + connection chip — duplicate of the legacy
          "LIVE • 67'" pill so the new hero feels self-contained. */}
      <div
        className={`shrink-0 inline-flex items-center gap-2 px-3 py-2 rounded-full ${pillTone}`}
        data-testid="match-minute-pill"
      >
        <span
          className={`w-2 h-2 rounded-full ${dotTone}`}
          aria-hidden="true"
        />
        <span className="font-mono font-black text-sm tabular-nums">
          {pillValue}
        </span>
        {pillCaption && (
          <span className="text-kicker font-bold uppercase tracking-widest font-headline">
            {pillCaption}
          </span>
        )}
      </div>
    </GlassPanel>
  );
}

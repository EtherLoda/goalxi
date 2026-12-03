"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { clsx } from "clsx";
import { TacticsEntryButton } from "@/components/tactics/shared/TacticsEntryButton";
import { MATCH_STATUS } from "@/lib/api";

interface MatchResult {
  id: number;
  homeTeam: string;
  homeTeamShort: string;
  homeTeamId?: number;
  awayTeam: string;
  awayTeamShort: string;
  awayTeamId?: number;
  homeScore: number;
  awayScore: number;
  scheduledAt?: string;
  status?: string;
  currentMinute?: number | null;
}

interface MatchweekResultsProps {
  lastRound: number | null;
  nextRound: number | null;
  lastRoundResults: MatchResult[];
  nextRoundMatches: MatchResult[];
  userTeamId?: number | null;
  /** Locale for the tactics entry href. */
  locale: string;
}

function MatchRow({
  match,
  showScore,
  showIcon = false,
  isUserHome = false,
  isUserAway = false,
  locale,
}: {
  match: MatchResult;
  showScore: boolean;
  showIcon?: boolean;
  isUserHome?: boolean;
  isUserAway?: boolean;
  locale: string;
}) {
  const isLive = match.status === MATCH_STATUS.IN_PROGRESS;
  const isCompleted = match.status === MATCH_STATUS.COMPLETED;
  const shouldShowScore = isLive || (showScore && isCompleted);
  const homeWin = isCompleted && shouldShowScore && match.homeScore > match.awayScore;
  const awayWin = isCompleted && shouldShowScore && match.awayScore > match.homeScore;
  const draw = isCompleted && shouldShowScore && match.homeScore === match.awayScore;
  const isUserInMatch = isUserHome || isUserAway;
  const isUpcoming =
    match.status === MATCH_STATUS.SCHEDULED || match.status === MATCH_STATUS.TACTICS_LOCKED;
  const showTacticsButton = Boolean(
    showIcon && isUserInMatch && isUpcoming && match.scheduledAt,
  );
  const matchHref = isLive
    ? `/${locale}/matches/live/${match.id}`
    : `/${locale}/matches/${match.id}`;

  return (
    // The row is a link, but the tactics button inside it is a link too, and
    // an <a> may not contain another. The anchor is therefore stretched over
    // the row (absolute inset-0) with the contents sitting above it and
    // ignoring pointer events — so a click anywhere on the row lands on the
    // anchor, while the button re-enables its own pointer events.
    <div className="relative flex items-center gap-2 py-1.5 px-2.5 rounded-lg hover:bg-white/5 transition-colors group">
      <Link
        href={matchHref}
        aria-label={`${match.homeTeam} vs ${match.awayTeam}`}
        className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60"
      />
      {/* Both club names in FULL, stacked. The column is ~270px and a
          Chinese club name is four to six characters, so a single line
          with a score pill in the middle could only ever show
          abbreviations. Stacking buys the width back: each name gets the
          whole column, and the pill sits outside both. */}
      <div className="pointer-events-none relative z-10 flex flex-1 min-w-0 flex-col gap-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={clsx(
              'w-1.5 h-1.5 rounded-full shrink-0',
              isLive && 'bg-primary animate-pulse',
              !isLive && homeWin && 'bg-primary shadow-[0_0_6px_rgba(0,228,121,0.7)]',
              !isLive && awayWin && 'bg-error/70',
              !isLive && draw && 'bg-on-surface-variant/40',
              !isLive && !shouldShowScore && 'bg-on-surface-variant/30',
            )}
          />
          <span
            className={clsx(
              'font-headline text-[11px] font-bold truncate',
              homeWin
                ? 'text-on-surface'
                : shouldShowScore && !isLive
                  ? 'text-on-surface-variant'
                  : 'text-on-surface',
              isUserHome && 'text-primary',
            )}
          >
            {match.homeTeam}
          </span>
          {showTacticsButton && isUserHome && (
            <span className="pointer-events-auto">
              <TacticsEntryButton
                matchId={match.id}
                matchStatus={match.status!}
                scheduledAt={match.scheduledAt!}
                variant="compact"
                locale={locale}
              />
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={clsx(
              'w-1.5 h-1.5 rounded-full shrink-0',
              isLive && 'bg-primary animate-pulse',
              !isLive && awayWin && 'bg-primary shadow-[0_0_6px_rgba(0,228,121,0.7)]',
              !isLive && homeWin && 'bg-error/70',
              !isLive && draw && 'bg-on-surface-variant/40',
              !isLive && !shouldShowScore && 'bg-on-surface-variant/30',
            )}
          />
          <span
            className={clsx(
              'font-headline text-[11px] font-bold truncate',
              awayWin
                ? 'text-on-surface'
                : shouldShowScore && !isLive
                  ? 'text-on-surface-variant'
                  : 'text-on-surface',
              isUserAway && 'text-primary',
            )}
          >
            {match.awayTeam}
          </span>
          {showTacticsButton && isUserAway && (
            <span className="pointer-events-auto">
              <TacticsEntryButton
                matchId={match.id}
                matchStatus={match.status!}
                scheduledAt={match.scheduledAt!}
                variant="compact"
                locale={locale}
              />
            </span>
          )}
        </div>
      </div>

      <div
        className={clsx(
          'pointer-events-none relative z-10 font-headline font-black px-2 py-1 rounded-md shrink-0 min-w-[46px] text-center text-[11px] tabular-nums flex flex-col items-center justify-center leading-tight',
          isLive
            ? 'bg-primary/15 text-primary border border-primary/30'
            : shouldShowScore
              ? homeWin
                ? 'bg-primary/15 text-primary'
                : awayWin
                  ? 'bg-error/10 text-error'
                  : 'bg-white/5 text-on-surface'
              : 'bg-white/5 text-on-surface-variant/60',
        )}
      >
        <span>
          {shouldShowScore ? `${match.homeScore}-${match.awayScore}` : 'vs'}
        </span>
        {isLive && match.currentMinute != null && (
          <span className="font-label text-[9px] font-bold text-primary/80">
            {match.currentMinute}&apos;
          </span>
        )}
      </div>
    </div>
  );
}

function RoundPanel({
  kicker,
  roundLabel,
  status,
  statusAccent,
  children,
}: {
  kicker: string;
  /**
   * Formatted season round label (e.g. "第 4 轮" / "Round 4"), or null
   * when there is nothing to label.
   */
  roundLabel: string | null;
  status: string;
  statusAccent: 'primary' | 'tertiary' | 'live';
  children: React.ReactNode;
}) {
  const statusClass =
    statusAccent === 'live'
      ? 'bg-primary/15 text-primary border border-primary/30'
      : statusAccent === 'primary'
        ? 'bg-primary/10 text-primary border border-primary/20'
        : 'bg-tertiary/10 text-tertiary border border-tertiary/20';

  return (
    <div className="glass-panel rounded-2xl overflow-hidden flex flex-col">
      <div className="flex items-center justify-between px-3 py-2 border-b border-white/5">
        <div className="flex items-center gap-2">
          <span className="font-label text-[9px] font-black uppercase tracking-[0.25em] text-primary">
            {kicker}
          </span>
          {roundLabel && (
            <span className="font-headline text-xs font-black text-on-surface tabular-nums">
              {roundLabel}
            </span>
          )}
        </div>
        <span
          className={clsx(
            'inline-flex items-center gap-1.5 font-label text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full',
            statusClass,
          )}
        >
          {statusAccent === 'live' && (
            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          )}
          {status}
        </span>
      </div>
      <div className="p-2 space-y-0.5 flex-1">{children}</div>
    </div>
  );
}

export default function MatchweekResults({
  lastRound,
  nextRound,
  lastRoundResults,
  nextRoundMatches,
  userTeamId,
  locale,
}: MatchweekResultsProps) {
  const t = useTranslations();
  const isLastRoundLive = lastRoundResults.some(
    (m) => m.status === MATCH_STATUS.IN_PROGRESS,
  );

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* This Round (Live or Last Completed) */}
      <RoundPanel
        kicker={t('league.sections.matchweek')}
        roundLabel={
          lastRound != null
            ? t('league.matchweek.round', { round: lastRound })
            : null
        }
        status={
          isLastRoundLive
            ? t('league.matchweek.live')
            : t('league.matchweek.completed')
        }
        statusAccent={isLastRoundLive ? 'live' : 'primary'}
      >
        {lastRoundResults.length > 0 ? (
          lastRoundResults.map((match) => (
            <MatchRow
              key={match.id}
              match={match}
              showScore={true}
              isUserHome={userTeamId === match.homeTeamId}
              isUserAway={userTeamId === match.awayTeamId}
              locale={locale}
            />
          ))
        ) : (
          <div className="text-center py-8 text-on-surface-variant text-xs">
            {t('league.matchweek.noResults')}
          </div>
        )}
      </RoundPanel>

      {/* Next Round */}
      <RoundPanel
        kicker={t('league.sections.nextMatchweek')}
        roundLabel={
          nextRound != null
            ? t('league.matchweek.round', { round: nextRound })
            : null
        }
        status={t('league.matchweek.upcoming')}
        statusAccent="tertiary"
      >
        {nextRoundMatches.length > 0 ? (
          nextRoundMatches.map((match) => {
            const isUserHome = !!userTeamId && match.homeTeamId === userTeamId;
            const isUserAway = !!userTeamId && match.awayTeamId === userTeamId;
            return (
              <MatchRow
                key={match.id}
                match={match}
                showScore={false}
                showIcon={true}
                isUserHome={isUserHome}
                isUserAway={isUserAway}
                locale={locale}
              />
            );
          })
        ) : (
          <div className="text-center py-8 text-on-surface-variant text-xs">
            {t('league.matchweek.noUpcoming')}
          </div>
        )}
      </RoundPanel>
    </div>
  );
}

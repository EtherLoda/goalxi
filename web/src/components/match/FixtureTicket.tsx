'use client';

import { AppIcon } from "@/components/icons/AppIcon";
import { clsx } from 'clsx';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import type { Match } from '@/lib/api';
import { TacticsEntryButton } from '@/components/tactics/shared/TacticsEntryButton';
import MatchTypeBadge from '@/components/match/MatchTypeBadge';

interface FixtureTicketProps {
  match: Match;
  isHome: boolean;
  locale: string;
  /** Live `now` so the embedded TacticsEntryButton can re-render its lock countdown. */
  now: number;
  /**
   * Whether the viewer may set tactics for this fixture. False while
   * browsing another club in view mode — the row is still readable, but
   * 「布阵」 must not be offered for a squad you don't manage.
   */
  showTactics?: boolean;
}

/**
 * Stadium "departure board" style upcoming fixture row.
 * Uses the team's primary jersey color as a vertical stripe + neon-glow date block.
 */
export function FixtureTicket({
  match,
  isHome,
  locale,
  now,
  showTactics = true,
}: FixtureTicketProps) {
  const t = useTranslations('matches.ticket');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const date = new Date(match.scheduledAt);

  // Locale-aware so a Chinese UI doesn't print "SAT / OCT / 02:00 PM".
  const monthLabel = format.dateTime(date, { month: 'short' }).toUpperCase();
  const dayLabel = format.dateTime(date, { weekday: 'short' }).toUpperCase();
  const timeLabel = format.dateTime(date, { hour: '2-digit', minute: '2-digit' });

  const matchHref = `/${locale}/matches/${match.id}${match.isYouth ? '?youth=1' : ''}`;

  return (
    <div
      className={clsx(
        'group relative flex items-stretch gap-0 rounded-2xl overflow-hidden',
        'bg-surface-container-low/70 backdrop-blur-xl',
        'border border-white/5 hover:border-white/15',
        'shadow-card hover:shadow-[0_8px_24px_rgba(0,0,0,0.45)]',
        'transition-all duration-base',
      )}
    >
      {/* Left edge: home matches glow green, away matches glow in the warm
          secondary. It used to take the jersey colour, which is a constant for
          every row of one club and told the reader nothing. */}
      <div
        className={clsx(
          'w-1.5 shrink-0',
          isHome
            ? 'bg-gradient-to-b from-primary to-primary/20 shadow-[0_0_18px_rgba(0,228,121,0.35)]'
            : 'bg-gradient-to-b from-secondary to-secondary/20 shadow-[0_0_18px_rgba(255,219,157,0.3)]',
        )}
        aria-hidden
      />

      {/* Date block — neon glow on the day number */}
      <div className="flex flex-col items-center justify-center px-4 py-3 border-r border-white/5 shrink-0 w-20">
        <span className="font-label text-kicker font-black uppercase tracking-widest text-on-surface-variant">
          {monthLabel}
        </span>
        <span
          className={clsx(
            'font-headline text-2xl font-black text-on-surface leading-none mt-0.5',
            isHome
              ? '[text-shadow:0_0_12px_rgba(0,228,121,0.4)]'
              : '[text-shadow:0_0_12px_rgba(255,219,157,0.35)]',
          )}
        >
          {date.getDate()}
        </span>
        <span className="font-label text-kicker font-bold uppercase tracking-widest text-on-surface-variant/70 mt-0.5">
          {dayLabel}
        </span>
      </div>

      {/* Middle: venue + opponent + meta */}
      <Link
        href={matchHref}
        className="flex-1 min-w-0 px-4 py-3 flex flex-col justify-center gap-1 hover:bg-white/2 transition-colors"
      >
        <div className="flex items-center gap-2 text-kicker font-label uppercase tracking-widest text-on-surface-variant">
          <MatchTypeBadge
            type={match.isYouth ? 'youth' : match.type}
            cupRound={match.cupRound ?? null}
            className="mr-0.5"
          />
          <span className="text-on-surface-variant/60 whitespace-nowrap shrink-0">
            {timeLabel}
          </span>
          {/* "Which season, which matchday" — the one fact that changes row
              to row. The competition name used to sit here too, repeated
              identically on every ticket of the same league. */}
          <span className="text-on-surface-variant/40">•</span>
          <span className="whitespace-nowrap shrink-0">
            {match.isYouth
              ? t('seasonWeekLine', {
                  season: match.season,
                  week: match.week,
                })
              : t('seasonLine', {
                  season: match.season,
                  round:
                    match.type === 'cup' && match.cupRound != null
                      ? match.cupRound + 1
                      : (match.round ?? match.week),
                })}
          </span>
        </div>
        {/* Both sides, always in home-away order: the stripe already says
            whether you are the host, so a separate HOME/AWAY chip was saying
            it twice and pushing the opponent out of the row. */}
        <div className="flex items-baseline gap-1.5 font-headline text-base font-bold text-on-surface">
          <span className="min-w-0 truncate">{match.homeTeam?.name ?? tCommon('tbd')}</span>
          <span className="shrink-0 text-label font-medium uppercase tracking-wider text-on-surface-variant/60">
            {tCommon('vs')}
          </span>
          <span className="min-w-0 truncate">{match.awayTeam?.name ?? tCommon('tbd')}</span>
        </div>
      </Link>

      {/* Right: tactics + arrow */}
      <div className="flex items-center gap-2 px-3 shrink-0">
        {showTactics && (
          <TacticsEntryButton
            matchId={match.id}
            matchStatus={match.status}
            scheduledAt={match.scheduledAt}
            variant="icon"
            locale={locale}
            now={now}
            isYouth={Boolean(match.isYouth)}
          />
        )}
        <Link
          href={matchHref}
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-on-surface-variant hover:text-primary hover:bg-white/5 transition-colors"
          aria-label="View match"
        >
          <AppIcon name="chevron_right" className="text-xl" />
        </Link>
      </div>
    </div>
  );
}

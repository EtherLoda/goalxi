'use client';

import { AppIcon } from '@/components/icons/AppIcon';
import { clsx } from 'clsx';
import { useTranslations } from 'next-intl';
import { TacticsEntryButton } from '@/components/tactics/shared/TacticsEntryButton';
import { MATCH_STATUS, type MatchStatus } from '@/lib/api';
import type { MatchdayGroup } from '@/lib/league-fixtures';

export interface FixtureBoardMatch {
  id: number;
  leagueId: number | null;
  season: number;
  week: number;
  round?: number | null;
  type?: string;
  scheduledAt: string;
  status: MatchStatus;
  homeScore: number | null;
  awayScore: number | null;
  homeTeam?: { id: number; name: string };
  awayTeam?: { id: number; name: string };
}

interface FixturesBoardProps {
  groups: MatchdayGroup<FixtureBoardMatch>[];
  userTeamId?: number | null;
  locale: string;
}

/**
 * Every fixture of the league: one row per week, one card per matchday.
 *
 * A week holds exactly three matchdays, so a row of three is not an arbitrary
 * column count — it is the calendar. Pairing the cards with their week (and
 * printing the week once, as a heading) also stops ten consecutive cards from
 * repeating "week 4 · round 1" three times each.
 */
export default function FixturesBoard({
  groups,
  userTeamId,
  locale,
}: FixturesBoardProps) {
  const t = useTranslations();
  const tCommon = useTranslations('common');

  if (groups.length === 0) {
    return (
      <div className="glass-panel rounded-2xl flex items-center justify-center border border-white/5 py-16">
        <div className="text-center max-w-sm">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 mb-4">
            <AppIcon name="event_busy" className="text-4xl text-primary" />
          </div>
          <p className="font-headline text-sm font-black text-on-surface mb-1">
            {t('league.empty.fixturesTitle')}
          </p>
          <p className="font-body text-xs text-on-surface-variant">
            {t('league.empty.fixturesDesc')}
          </p>
        </div>
      </div>
    );
  }

  // One bucket per week, keeping the order `groupMatchdays` produced.
  const weeks: { week: number; matchdays: MatchdayGroup<FixtureBoardMatch>[] }[] = [];
  for (const group of groups) {
    const last = weeks[weeks.length - 1];
    if (last && last.week === group.week) {
      last.matchdays.push(group);
    } else {
      weeks.push({ week: group.week, matchdays: [group] });
    }
  }

  return (
    <div className="space-y-5">
      {weeks.map(({ week, matchdays }) => (
        <section key={week} className="space-y-2">
          <h2 className="font-label text-kicker font-black uppercase tracking-[0.22em] text-on-surface-variant/70">
            {t('league.matchweek.week', { week })}
          </h2>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {matchdays.map(({ key, round, matches }) => (
              <MatchdayCard
                key={key}
                round={round}
                matches={matches}
                userTeamId={userTeamId}
                locale={locale}
                t={t}
                tCommon={tCommon}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

interface MatchdayCardProps {
  round: number;
  matches: FixtureBoardMatch[];
  userTeamId?: number | null;
  locale: string;
  t: ReturnType<typeof useTranslations>;
  tCommon: ReturnType<typeof useTranslations>;
}

function MatchdayCard({
  round,
  matches,
  userTeamId,
  locale,
  t,
  tCommon,
}: MatchdayCardProps) {
  const hasCompleted = matches.some((m) => m.status === MATCH_STATUS.COMPLETED);
  const hasUpcoming = matches.some(
    (m) =>
      m.status === MATCH_STATUS.SCHEDULED ||
      m.status === MATCH_STATUS.TACTICS_LOCKED,
  );

  return (
    <div className="glass-panel rounded-2xl p-3 border border-white/5">
      <div className="flex items-center justify-between mb-1.5 px-1">
        <span className="font-label text-[9px] font-black uppercase tracking-[0.22em] text-primary">
          {t('league.matchweek.round', { round })}
        </span>
        {hasCompleted && (
          <span className="font-label text-[9px] font-black uppercase tracking-widest px-2 py-0.5 bg-primary/10 text-primary rounded-full">
            {t('league.matchweek.completed')}
          </span>
        )}
        {hasUpcoming && !hasCompleted && (
          <span className="font-label text-[9px] font-black uppercase tracking-widest px-2 py-0.5 bg-tertiary/10 text-tertiary rounded-full">
            {t('league.matchweek.upcoming')}
          </span>
        )}
      </div>

      <div className="space-y-1">
        {matches.map((match) => {
          const isMatchCompleted = match.status === MATCH_STATUS.COMPLETED;
          const isUpcoming =
            match.status === MATCH_STATUS.SCHEDULED ||
            match.status === MATCH_STATUS.TACTICS_LOCKED;
          const homeName = match.homeTeam?.name || tCommon('tbd');
          const awayName = match.awayTeam?.name || tCommon('tbd');
          const isUserHome = userTeamId && match.homeTeam?.id === userTeamId;
          const isUserAway = userTeamId && match.awayTeam?.id === userTeamId;
          const isUserMatch = Boolean(isUserHome || isUserAway);
          const showTactics = Boolean(isUpcoming && isUserMatch);

          return (
            <div
              key={match.id}
              className="flex items-center justify-between text-[11px] py-1.5 px-2.5 rounded-lg hover:bg-white/5 transition-colors"
            >
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                <span
                  className={clsx(
                    'font-headline font-bold truncate',
                    isUserHome ? 'text-primary' : 'text-on-surface',
                  )}
                >
                  {homeName}
                </span>
                {showTactics && isUserHome && (
                  <TacticsEntryButton
                    matchId={match.id}
                    matchStatus={match.status}
                    scheduledAt={match.scheduledAt}
                    variant="compact"
                    locale={locale}
                  />
                )}
              </div>
              <div
                className={clsx(
                  'font-headline font-black px-2 py-1 rounded-md shrink-0 mx-2 min-w-[46px] text-center tabular-nums',
                  isMatchCompleted
                    ? 'bg-primary/15 text-primary'
                    : 'bg-white/5 text-on-surface-variant/60',
                )}
              >
                {isMatchCompleted
                  ? `${match.homeScore ?? 0}-${match.awayScore ?? 0}`
                  : tCommon('vs')}
              </div>
              <div className="flex items-center gap-1.5 flex-1 min-w-0 justify-end">
                {showTactics && isUserAway && (
                  <TacticsEntryButton
                    matchId={match.id}
                    matchStatus={match.status}
                    scheduledAt={match.scheduledAt}
                    variant="compact"
                    locale={locale}
                  />
                )}
                <span
                  className={clsx(
                    'font-headline font-bold truncate text-right',
                    isUserAway ? 'text-primary' : 'text-on-surface',
                  )}
                >
                  {awayName}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

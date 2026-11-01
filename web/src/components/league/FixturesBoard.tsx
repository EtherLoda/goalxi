'use client';

import { AppIcon } from '@/components/icons/AppIcon';
import { clsx } from 'clsx';
import { useTranslations } from 'next-intl';
import { TacticsEntryButton } from '@/components/tactics/shared/TacticsEntryButton';
import { MATCH_STATUS, type Match } from '@/lib/api';
import type { MatchdayGroup } from '@/lib/league-fixtures';

interface FixturesBoardProps {
  groups: MatchdayGroup<Match>[];
  userTeamId?: string;
  locale: string;
}

/**
 * Every fixture of the league, one card per matchday.
 *
 * It used to be a tab inside the standings panel, which meant the panel had
 * to be tall enough for sixteen standings rows AND scroll its own fixture
 * list on top of that. The rail links here instead, so the board can breathe
 * and the standings column keeps its natural height.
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

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
      {groups.map(({ key, week, round, matches }) => {
        const hasCompleted = matches.some(
          (m) => m.status === MATCH_STATUS.COMPLETED,
        );
        const hasUpcoming = matches.some(
          (m) =>
            m.status === MATCH_STATUS.SCHEDULED ||
            m.status === MATCH_STATUS.TACTICS_LOCKED,
        );

        return (
          <div
            key={key}
            className="glass-panel rounded-2xl p-3 border border-white/5"
          >
            <div className="flex items-center justify-between mb-1.5 px-1">
              {/* The label needs BOTH numbers: a season runs three
                  matchdays per week, so "round" alone repeats itself three
                  times and "week" alone names the whole trio. */}
              <span className="font-label text-[9px] font-black uppercase tracking-[0.22em] text-primary">
                {t('league.matchweek.weekRound', { week, round })}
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
                const isMatchCompleted =
                  match.status === MATCH_STATUS.COMPLETED;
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
      })}
    </div>
  );
}

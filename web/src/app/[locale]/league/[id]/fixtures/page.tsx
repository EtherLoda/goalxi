'use client';

import { AppIcon } from '@/components/icons/AppIcon';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { api, type League, type LeagueFixtures, type LeagueMatchSummary } from '@/lib/api';
import {
  fetchCached,
  getCachedEntry,
  LEAGUE_CACHE_TTL,
  setCachedEntry,
} from '@/lib/client-cache';
import { useAuth } from '@/contexts/AuthContext';
import FixturesBoard from '@/components/league/FixturesBoard';
import { groupMatchdays } from '@/lib/league-fixtures';

/**
 * Every fixture of the league, one card per matchday.
 *
 * Lives on its own page because the standings card has to be exactly sixteen
 * rows tall: a fixture list inside the same panel had to scroll inside a
 * scroll box, and the two subjects never belonged together anyway.
 */
export default function LeagueFixturesPage() {
  const t = useTranslations();
  const params = useParams();
  const leagueId = params.id as string;
  const locale = (params.locale as string) || 'en';
  const { team } = useAuth();

  const [league, setLeague] = useState<League | null>(null);
  const [matches, setMatches] = useState<LeagueMatchSummary[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cacheKey = `league:fixtures:${leagueId}`;

    const applyData = (data: LeagueFixtures) => {
      if (cancelled) return;
      setLeague(data.league);
      setMatches(data.matches);
      setCachedEntry(
        `league:info:${leagueId}`,
        data.league,
        LEAGUE_CACHE_TTL.league.staleTimeMs,
        LEAGUE_CACHE_TTL.league.gcTimeMs,
      );
    };

    const leagueHit = getCachedEntry<League>(`league:info:${leagueId}`);
    if (leagueHit) setLeague(leagueHit.data);

    const hit = getCachedEntry<LeagueFixtures>(cacheKey);
    if (hit) applyData(hit.data);

    fetchCached(cacheKey, () => api.leagues.getFixtures(leagueId), {
      ...LEAGUE_CACHE_TTL.fixtures,
      onRevalidate: applyData,
    })
      .then(applyData)
      .catch(() => {
        if (!cancelled && !hit) setMatches([]);
      });

    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  const groups = matches ? groupMatchdays(matches) : null;

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-[1280px] mx-auto w-full">
      <div className="flex items-start justify-between gap-4">
        <Link
          href={`/${locale}/league/${leagueId}`}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full glass-panel border border-white/10 font-label text-[10px] font-black uppercase tracking-[0.2em] text-on-surface-variant hover:text-on-surface hover:border-white/20 transition-colors"
        >
          <AppIcon name="arrow_back" className="text-base" />
          <span>{t('common.back')}</span>
        </Link>

        <div className="text-right">
          <span className="block font-label text-[10px] font-black uppercase tracking-[0.3em] text-primary">
            {league?.name || t('league.hero.kicker')}
          </span>
          <h1 className="font-headline text-3xl md:text-4xl font-black tracking-tighter text-on-surface uppercase italic leading-none mt-1">
            {t('league.moreInfo.fixtures')}
          </h1>
        </div>
      </div>

      {groups === null ? (
        <div className="glass-panel rounded-2xl p-12 flex items-center justify-center">
          <AppIcon name="progress_activity" className="text-4xl text-primary animate-spin" />
        </div>
      ) : (
        <FixturesBoard groups={groups} userTeamId={team?.id} locale={locale} />
      )}
    </div>
  );
}

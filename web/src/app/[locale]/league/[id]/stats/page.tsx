'use client';

import { AppIcon } from '@/components/icons/AppIcon';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { api, type League } from '@/lib/api';

/**
 * League statistics.
 *
 * There is no statistics endpoint yet, so this states that plainly instead of
 * faking a dashboard. It exists now so the rail has somewhere to point and so
 * the empty state is written by someone who knows it is empty.
 */
export default function LeagueStatsPage() {
  const t = useTranslations();
  const params = useParams();
  const leagueId = params.id as string;
  const locale = (params.locale as string) || 'en';

  const [league, setLeague] = useState<League | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.leagues
      .getById(leagueId)
      .then((data) => {
        if (!cancelled) setLeague(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-[1600px] mx-auto w-full">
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
            {t('league.moreInfo.statistics')}
          </h1>
        </div>
      </div>

      <div className="glass-panel rounded-2xl flex items-center justify-center border border-white/5 py-16">
        <div className="text-center max-w-sm">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 mb-4">
            <AppIcon name="analytics" className="text-4xl text-primary" />
          </div>
          <p className="font-headline text-sm font-black text-on-surface mb-1">
            {t('league.empty.dataTitle')}
          </p>
          <p className="font-body text-xs text-on-surface-variant">
            {t('league.empty.dataDesc')}
          </p>
        </div>
      </div>
    </div>
  );
}

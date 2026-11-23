'use client';

import { AppIcon, type MaterialIconName } from '@/components/icons/AppIcon';
import Link from 'next/link';
import { useTranslations } from 'next-intl';

interface LeagueMoreInfoProps {
  locale: string;
  leagueId: string;
}

/**
 * The rail's "more information" card: three destinations that used to be two
 * tabs inside the standings panel plus a dot-menu in the header corner.
 *
 * Each row is a link, one per line, because the labels are long in both
 * languages and a horizontal row of three would have to abbreviate them.
 */
export default function LeagueMoreInfo({ locale, leagueId }: LeagueMoreInfoProps) {
  const t = useTranslations();

  const rows: { key: 'fixtures' | 'statistics' | 'history' | 'news'; icon: MaterialIconName; href: string }[] = [
    {
      key: 'fixtures',
      icon: 'event',
      href: `/${locale}/league/${leagueId}/fixtures`,
    },
    {
      key: 'statistics',
      icon: 'analytics',
      href: `/${locale}/league/${leagueId}/stats`,
    },
    {
      key: 'history',
      icon: 'history',
      href: `/${locale}/league/${leagueId}/history`,
    },
    {
      key: 'news',
      icon: 'inbox',
      href: `/${locale}/league/${leagueId}/news`,
    },
  ];

  return (
    <div className="glass-panel rounded-2xl overflow-hidden border border-white/5">
      <div className="px-4 pt-4 pb-2">
        <h3 className="font-label text-kicker font-black uppercase tracking-[0.18em] text-on-surface-variant">
          {t('league.moreInfo.title')}
        </h3>
      </div>

      <div className="divide-y divide-white/5">
        {rows.map((row) => (
          <Link
            key={row.key}
            href={row.href}
            className="flex items-center gap-3 px-4 py-3 hover:bg-white/5 transition-colors group"
          >
            <AppIcon
              name={row.icon}
              className="text-base text-primary shrink-0"
            />
            <span className="font-headline text-xs font-bold text-on-surface group-hover:text-primary transition-colors flex-1 min-w-0 leading-tight">
              {t(`league.moreInfo.${row.key}`)}
            </span>
            <AppIcon
              name="chevron_right"
              className="text-base text-on-surface-variant/50 shrink-0"
            />
          </Link>
        ))}
      </div>
    </div>
  );
}

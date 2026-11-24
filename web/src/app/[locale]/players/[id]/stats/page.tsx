'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { api, type Player } from '@/lib/api';
import { PlayerSeasonStatsCard } from '@/components/player/PlayerSeasonStatsCard';

/**
 * The player's season stats on their own page, reached from the profile's
 * right column like the match log, so the profile itself stays short.
 */
export default function PlayerStatsPage() {
  const params = useParams<{ locale: string; id: string }>();
  const t = useTranslations('player_profile');
  const playerId = Number(params?.id);
  const locale = params?.locale ?? 'zh';

  const [player, setPlayer] = useState<Player | null>(null);

  useEffect(() => {
    if (!Number.isFinite(playerId)) return;
    let cancelled = false;
    api.players
      .getById(playerId)
      .then((loaded) => {
        if (!cancelled) setPlayer(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [playerId]);

  return (
    <div className="mx-auto w-full max-w-[720px] p-6 pt-8">
      <Link
        href={`/${locale}/players/${playerId}`}
        className="mb-panel inline-flex items-center gap-micro font-label text-kicker font-bold uppercase tracking-[0.08em] text-on-surface-variant transition-colors duration-quick hover:text-primary"
      >
        <span aria-hidden="true">←</span>
        {t('back')}
      </Link>

      <div className="glass-panel overflow-hidden rounded-2xl">
        <div className="flex flex-col gap-micro p-panel">
          <span className="font-label text-kicker font-bold uppercase tracking-[0.12em] text-outline">
            {t('nav.stats')}
          </span>
          <h1 className="font-headline text-2xl font-black tracking-tight text-on-surface">
            {player?.name ?? ''}
          </h1>
        </div>

        <div className="border-t border-outline-variant/30 p-panel">
          {Number.isFinite(playerId) ? <PlayerSeasonStatsCard playerId={playerId} /> : null}
        </div>
      </div>
    </div>
  );
}

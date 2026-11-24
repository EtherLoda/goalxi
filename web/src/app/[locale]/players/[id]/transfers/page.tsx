'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { api, type Player, type PlayerTransfer } from '@/lib/api';

/**
 * A player's transfer history as its own page, like events and matches:
 * date, selling club → buying club, fee, and the PWI he had at the time.
 */
export default function PlayerTransfersPage() {
  const params = useParams<{ locale: string; id: string }>();
  const t = useTranslations('player_profile');
  const tCommon = useTranslations('common');
  const intlLocale = useLocale();
  const playerId = Number(params?.id);
  const locale = params?.locale ?? 'zh';

  const [player, setPlayer] = useState<Player | null>(null);
  const [transfers, setTransfers] = useState<PlayerTransfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!Number.isFinite(playerId)) return;
    let cancelled = false;
    Promise.all([
      api.players.getById(playerId),
      api.players.getTransfers(playerId).catch(() => {
        if (!cancelled) setFailed(true);
        return [] as PlayerTransfer[];
      }),
    ])
      .then(([loadedPlayer, loadedTransfers]) => {
        if (cancelled) return;
        setPlayer(loadedPlayer);
        setTransfers(loadedTransfers);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [playerId]);

  const dateFmt = new Intl.DateTimeFormat(intlLocale === 'zh' ? 'zh-CN' : 'en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const club = (team: PlayerTransfer['fromTeam']) =>
    team.name ? (
      <Link href={`/${locale}/teams/${team.id}`} className="hover:text-primary">
        {team.name}
      </Link>
    ) : (
      <span className="text-outline">{t('transfers.unknownClub')}</span>
    );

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
            {t('nav.transfers')}
          </span>
          <h1 className="font-headline text-2xl font-black tracking-tight text-on-surface">
            {player?.name ?? ''}
          </h1>
        </div>

        {loading ? (
          <div className="p-panel">
            <div className="h-16 animate-pulse rounded-xl bg-surface-container-high/60" />
          </div>
        ) : failed ? (
          <p className="p-panel font-label text-label text-on-surface-variant">{t('transfers.error')}</p>
        ) : transfers.length === 0 ? (
          <p className="p-panel font-label text-label text-on-surface-variant/60">{t('transfers.empty')}</p>
        ) : (
          <table className="w-full text-label">
            <thead>
              <tr className="border-t border-outline-variant/30 text-left font-label text-kicker uppercase tracking-[0.08em] text-outline">
                <th className="px-panel py-tight font-bold">{t('transfers.date')}</th>
                <th className="px-tight py-tight font-bold">{t('transfers.age')}</th>
                <th className="px-tight py-tight font-bold">{t('transfers.clubs')}</th>
                <th className="px-tight py-tight text-right font-bold">{t('transfers.price')}</th>
                <th className="px-panel py-tight text-right font-bold">{t('transfers.pwi')}</th>
              </tr>
            </thead>
            <tbody>
              {transfers.map((row) => (
                <tr key={row.id} className="border-t border-outline-variant/20">
                  <td className="px-panel py-tight tabular-nums text-on-surface-variant">
                    {dateFmt.format(new Date(row.date))}
                    <span className="block text-kicker text-outline">
                      {t('transfers.season', { n: row.season })}
                    </span>
                  </td>
                  <td className="px-tight py-tight tabular-nums text-on-surface-variant">
                    {row.ageYears === null
                      ? '—'
                      : tCommon('ageFormat', { y: row.ageYears, d: row.ageDays ?? 0 })}
                  </td>
                  <td className="px-tight py-tight text-on-surface">
                    {club(row.fromTeam)}
                    <span className="mx-micro text-outline" aria-hidden="true">→</span>
                    {club(row.toTeam)}
                  </td>
                  <td className="px-tight py-tight text-right font-bold tabular-nums text-on-surface">
                    {tCommon('currencySymbol') + row.price.toLocaleString()}
                  </td>
                  <td className="px-panel py-tight text-right tabular-nums text-on-surface-variant">
                    {row.pwiDisplay ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

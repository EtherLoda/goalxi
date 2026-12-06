'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { AppIcon } from '@/components/icons/AppIcon';
import { ConfirmDialog } from '@/components/academy/AcademyUi';
import { api, type Player } from '@/lib/api';

interface PlayerOwnerActionsPanelProps {
  player: Player;
  onListClick: () => void;
  onReleased: () => void;
  onError?: (message: string) => void;
}

/**
 * Right-rail actions card on your own senior player's profile:
 * List for transfer (挂牌) and Release to free agency (解约).
 */
export function PlayerOwnerActionsPanel({
  player,
  onListClick,
  onReleased,
  onError,
}: PlayerOwnerActionsPanelProps) {
  const t = useTranslations('player_profile.actions');
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [releasing, setReleasing] = useState(false);

  const handleRelease = async () => {
    setConfirmRelease(false);
    setReleasing(true);
    try {
      await api.players.release(player.id);
      onReleased();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : t('releaseError'));
    } finally {
      setReleasing(false);
    }
  };

  return (
    <div className="glass-panel flex flex-col gap-tight rounded-2xl p-panel">
      <span className="font-label text-kicker font-bold uppercase tracking-[0.12em] text-on-surface-variant">
        {t('title')}
      </span>

      <div className="flex gap-tight">
        <button
          type="button"
          disabled={Boolean(player.onTransfer) || releasing}
          onClick={onListClick}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/12 px-3 py-2.5 font-label text-label font-bold text-primary transition-colors duration-quick hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <AppIcon name="sell" className="text-sm" />
          <span>{player.onTransfer ? t('listed') : t('list')}</span>
        </button>

        <button
          type="button"
          disabled={Boolean(player.onTransfer) || releasing}
          title={player.onTransfer ? t('releaseBlockedListed') : t('release')}
          onClick={() => setConfirmRelease(true)}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/40 bg-white/[0.02] px-3 py-2.5 font-label text-label font-bold text-on-surface-variant transition-colors duration-quick hover:border-error/40 hover:bg-error/10 hover:text-error disabled:cursor-not-allowed disabled:opacity-40"
        >
          <AppIcon name="person_remove" className="text-sm" />
          <span>{t('release')}</span>
        </button>
      </div>

      {player.onTransfer ? (
        <p className="text-kicker text-outline">{t('releaseBlockedListed')}</p>
      ) : null}

      <ConfirmDialog
        open={confirmRelease}
        title={t('releaseTitle')}
        body={t('releaseConfirm', { name: player.name })}
        confirmLabel={t('confirm')}
        cancelLabel={t('cancel')}
        danger
        onConfirm={handleRelease}
        onCancel={() => setConfirmRelease(false)}
      />
    </div>
  );
}

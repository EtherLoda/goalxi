'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { AppIcon, type MaterialIconName } from '@/components/icons/AppIcon';
import type { Player } from '@/lib/api';
import { PositionChip, PositionModal, ShirtNumberModal } from './PlayerLabelModals';

interface PlayerOwnerLabelsPanelProps {
  player: Player;
  onSaved: (labels: { position?: string | null; shirtNumber?: number | null }) => void;
}

function ActionTile({
  icon,
  label,
  value,
  onClick,
}: {
  icon: MaterialIconName;
  label: string;
  value: React.ReactNode;
  onClick?: () => void;
}) {
  const locked = !onClick;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={locked}
      title={label}
      className={`group flex min-w-0 flex-1 flex-col gap-1 rounded-xl border border-white/[0.06] bg-white/[0.02] px-tight py-2.5 text-left transition-colors duration-quick ${
        locked ? 'cursor-default' : 'hover:border-primary/30 hover:bg-primary/[0.06]'
      }`}
    >
      <span className="flex items-center gap-micro font-label text-kicker uppercase tracking-[0.08em] text-outline transition-colors group-enabled:group-hover:text-primary">
        <AppIcon name={icon} className="text-kicker" />
        <span className="truncate">{label}</span>
      </span>
      <span className="flex h-6 items-center truncate">{value}</span>
    </button>
  );
}

/** Right-rail card on your own player's profile: shirt number + pitch position. */
export function PlayerOwnerLabelsPanel({ player, onSaved }: PlayerOwnerLabelsPanelProps) {
  const t = useTranslations('player_profile.labels');
  const [modal, setModal] = useState<'number' | 'position' | null>(null);

  return (
    <div className="glass-panel flex flex-col gap-tight rounded-2xl p-panel">
      <span className="font-label text-kicker font-bold uppercase tracking-[0.12em] text-on-surface-variant">
        {t('title')}
      </span>

      <div className="flex gap-tight">
      <ActionTile
        icon="checkroom"
        label={t('changeNumber')}
        onClick={() => setModal('number')}
        value={
          player.shirtNumber != null ? (
            <span className="font-headline text-base font-black tabular-nums text-on-surface">#{player.shirtNumber}</span>
          ) : (
            <span className="text-label text-outline">{t('unassigned')}</span>
          )
        }
      />
      <ActionTile
        icon="sports_soccer"
        label={t('setPosition')}
        onClick={player.isGoalkeeper ? undefined : () => setModal('position')}
        value={
          player.isGoalkeeper ? (
            <span className="flex items-center gap-tight">
              <PositionChip code="GK" size="sm" />
              <span className="text-label text-on-surface">{t('gkFixed')}</span>
            </span>
          ) : player.position ? (
            <span className="flex items-center gap-tight">
              <PositionChip code={player.position} size="sm" />
              <span className="text-label text-on-surface">{t(`positions.${player.position}`)}</span>
            </span>
          ) : (
            <span className="text-label text-outline">{t('unassigned')}</span>
          )
        }
      />
      </div>

      <ShirtNumberModal
        open={modal === 'number'}
        player={player}
        onClose={() => setModal(null)}
        onSaved={(shirtNumber) => onSaved({ shirtNumber })}
      />
      <PositionModal
        open={modal === 'position' && !player.isGoalkeeper}
        player={player}
        onClose={() => setModal(null)}
        onSaved={(position) => onSaved({ position })}
      />
    </div>
  );
}

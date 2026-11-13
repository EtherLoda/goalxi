'use client';

import { useMemo, type ReactNode } from 'react';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { KickerLabel } from '@/components/ui/KickerLabel';
import { SquadPlayerRow } from './SquadPlayerRow';
import { SquadSortMenu } from './SquadSortMenu';
import { sortSquad, type SquadSort } from './squad-sort';
import type { Player } from '@/lib/api';

interface SquadPlayerListProps {
  players: Player[];
  selectedPlayerId: number | null;
  onSelect: (player: Player) => void;
  locale: string;
  sort: SquadSort;
  onSortChange: (sort: SquadSort) => void;
  title: string;
  countLabel?: string;
  emptyText?: string;
  className?: string;
  headerAction?: ReactNode;
  footer?: ReactNode;
  renderRow?: (player: Player, isSelected: boolean) => ReactNode;
}

/**
 * The roster rail shared by the squad page and the training ground.
 *
 * Sorting lives here rather than in either page: both surfaces must agree on
 * what "overall" or "age" means, and a page that forgets to sort would silently
 * show a different order than the squad screen. The row itself stays
 * replaceable so training can wrap it with drag state without forking the
 * roster's visual language.
 */
export function SquadPlayerList({
  players,
  selectedPlayerId,
  onSelect,
  locale,
  sort,
  onSortChange,
  title,
  countLabel,
  emptyText,
  className = '',
  headerAction,
  footer,
  renderRow,
}: SquadPlayerListProps) {
  const sorted = useMemo(() => sortSquad(players, sort), [players, sort]);

  return (
    <GlassPanel
      size="sm"
      className={`flex flex-col overflow-hidden ${className}`}
    >
      <div className="flex items-center justify-between gap-tight px-micro pb-tight pt-micro">
        <div className="flex min-w-0 items-baseline gap-tight">
          <KickerLabel>{title}</KickerLabel>
          <span className="shrink-0 font-label text-kicker tabular-nums text-outline">
            {countLabel ?? players.length}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {headerAction}
          <SquadSortMenu sort={sort} onChange={onSortChange} />
        </div>
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
        {players.length === 0 ? (
          <p className="px-2 py-8 text-center text-label text-on-surface-variant/60">
            {emptyText ?? '—'}
          </p>
        ) : (
          <div className="flex flex-col gap-0.5">
            {sorted.map((player) => {
              const isSelected = selectedPlayerId === player.id;
              return (
                <div key={player.id}>
                  {renderRow ? (
                    renderRow(player, isSelected)
                  ) : (
                    <SquadPlayerRow
                      player={player}
                      isSelected={isSelected}
                      locale={locale}
                      onSelect={onSelect}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {footer ? <div className="border-t border-white/[0.06] pt-tight">{footer}</div> : null}
    </GlassPanel>
  );
}

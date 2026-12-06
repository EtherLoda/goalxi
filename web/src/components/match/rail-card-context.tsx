'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { YouthMatchRosterPlayer } from '@/lib/api';

/**
 * The rail's card deck state: one card at a time, either a player or a club.
 *
 * A card is not a modal and not a route — it slides into the right rail in
 * place of the match panels, so the pitch keeps its width and the reader can
 * still see what they clicked on. That means the state has to live above both
 * the rail and every name that can open a card (pitch markers, commentary,
 * highlights, the score header), which is what this context is.
 *
 * The two kinds share one slot on purpose: opening a club while a player card
 * is up replaces it, so the deck never has to decide which one wins.
 */
interface RailCardValue {
  /** Player currently in the rail, or null when the rail shows something else. */
  readonly playerId: number | null;
  /** Club currently in the rail, or null. */
  readonly teamId: number | null;
  readonly isYouthMatch: boolean;
  readonly youthPlayersById: ReadonlyMap<number, YouthMatchRosterPlayer>;
  readonly openPlayer: (playerId: number) => void;
  readonly closePlayer: () => void;
  readonly openTeam: (teamId: number) => void;
  readonly closeTeam: () => void;
}

type RailCard = { kind: 'player'; id: number } | { kind: 'team'; id: number };

const RailCardContext = createContext<RailCardValue | null>(null);
const EMPTY_YOUTH_MAP: ReadonlyMap<number, YouthMatchRosterPlayer> = new Map();

export function RailCardProvider({
  children,
  isYouthMatch = false,
  youthPlayersById = EMPTY_YOUTH_MAP,
}: {
  children: ReactNode;
  isYouthMatch?: boolean;
  youthPlayersById?: ReadonlyMap<number, YouthMatchRosterPlayer>;
}) {
  const [card, setCard] = useState<RailCard | null>(null);

  const openPlayer = useCallback(
    (next: number) => {
      if (!Number.isInteger(next) || next === 0) return;
      if (!isYouthMatch && next < 0) return;
      setCard({ kind: 'player', id: next });
    },
    [isYouthMatch],
  );

  const openTeam = useCallback((next: number) => {
    if (!Number.isInteger(next) || next <= 0) return;
    setCard({ kind: 'team', id: next });
  }, []);

  const closePlayer = useCallback(() => setCard(null), []);
  const closeTeam = useCallback(() => setCard(null), []);

  const value = useMemo<RailCardValue>(
    () => ({
      playerId: card?.kind === 'player' ? card.id : null,
      teamId: card?.kind === 'team' ? card.id : null,
      isYouthMatch,
      youthPlayersById,
      openPlayer,
      closePlayer,
      openTeam,
      closeTeam,
    }),
    [card, isYouthMatch, youthPlayersById, openPlayer, closePlayer, openTeam, closeTeam],
  );

  return <RailCardContext.Provider value={value}>{children}</RailCardContext.Provider>;
}

/**
 * Optional read: the pitch is also rendered on the tactics pages, where there
 * is no provider and no card to open. Those callers get `null` and simply do
 * not wire a click handler.
 */
export function useRailCardOptional(): RailCardValue | null {
  return useContext(RailCardContext);
}

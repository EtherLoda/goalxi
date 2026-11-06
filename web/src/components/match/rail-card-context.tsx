'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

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
  readonly teamId: string | null;
  readonly openPlayer: (playerId: number) => void;
  readonly closePlayer: () => void;
  readonly openTeam: (teamId: string) => void;
  readonly closeTeam: () => void;
}

type RailCard = { kind: 'player'; id: number } | { kind: 'team'; id: string };

const RailCardContext = createContext<RailCardValue | null>(null);

export function RailCardProvider({ children }: { children: ReactNode }) {
  const [card, setCard] = useState<RailCard | null>(null);

  const openPlayer = useCallback((next: number) => {
    // Guard the ids that reach us from event payloads: they travel as strings
    // over the websocket, and a 0/NaN would open a card that can never load.
    if (!Number.isInteger(next) || next <= 0) return;
    setCard({ kind: 'player', id: next });
  }, []);

  const openTeam = useCallback((next: string) => {
    if (typeof next !== 'string' || next.length === 0) return;
    setCard({ kind: 'team', id: next });
  }, []);

  const closePlayer = useCallback(() => setCard(null), []);
  const closeTeam = useCallback(() => setCard(null), []);

  const value = useMemo<RailCardValue>(
    () => ({
      playerId: card?.kind === 'player' ? card.id : null,
      teamId: card?.kind === 'team' ? card.id : null,
      openPlayer,
      closePlayer,
      openTeam,
      closeTeam,
    }),
    [card, openPlayer, closePlayer, openTeam, closeTeam],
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

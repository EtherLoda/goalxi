'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { PlayerCardPanel } from './PlayerCardPanel';
import { TeamCardPanel } from './TeamCardPanel';
import { useRailCardOptional } from './rail-card-context';

/** Height of the sticky app header — a card scrolled to the very top would hide under it. */
const HEADER_OFFSET = 88;

/**
 * The right rail as a two-panel deck.
 *
 * Closed, it is exactly the old rail. Opened, the match panels slide out to
 * the left while the card slides in from the right — the reader keeps the
 * match in view and the pitch never changes width, which is the whole point
 * of putting the card here instead of in a modal.
 *
 * One card at a time: the player card or the club card, whichever name was
 * clicked last (see rail-card-context).
 *
 * The panels stay in flow so the rail keeps its height; the card is layered
 * above them. Both move by `translate-x-full`, i.e. exactly one rail width.
 */
export function MatchRailDeck({ children }: { children: ReactNode }) {
  const context = useRailCardOptional();
  const open = context?.playerId != null || context?.teamId != null;
  const cardRef = useRef<HTMLDivElement | null>(null);
  // The deck's height comes from the match panels in flow; the card is layered
  // absolutely on top of them. On a short rail — a scheduled fixture, whose
  // only panel is the match dossier — the card is taller than the deck and
  // `overflow-hidden` (needed for the slide) cut its last rows off. Measure the
  // card and give the deck at least that much room while it is open.
  const [cardHeight, setCardHeight] = useState(0);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => setCardHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The names that open a card are all over the page (the team sheet sits far
  // below the rail on a long report). Opening one while the rail is off-screen
  // would look like nothing happened, so pull the card into view — but only
  // when it is actually out of view, and never over the sticky header.
  useEffect(() => {
    if (!open) return;
    const el = cardRef.current;
    if (!el) return;
    const { top } = el.getBoundingClientRect();
    const offscreenAbove = top < HEADER_OFFSET;
    const offscreenBelow = top > window.innerHeight - 120;
    if (!offscreenAbove && !offscreenBelow) return;
    // `scroll-mt-24` on the card keeps it clear of the sticky header.
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [open, context?.playerId, context?.teamId]);

  return (
    <div
      className="relative w-full overflow-hidden"
      data-rail-deck={open ? 'card' : 'match'}
      style={open && cardHeight > 0 ? { minHeight: cardHeight } : undefined}
    >
      <div
        aria-hidden={open || undefined}
        className={`flex flex-col gap-3 transition-transform duration-300 ease-out motion-reduce:transition-none ${
          open ? '-translate-x-full' : 'translate-x-0'
        }`}
      >
        {children}
      </div>
      <div
        ref={cardRef}
        className={`absolute inset-x-0 top-0 scroll-mt-24 transition-transform duration-300 ease-out motion-reduce:transition-none ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {context?.teamId != null ? (
          <TeamCardPanel />
        ) : context ? (
          <PlayerCardPanel />
        ) : null}
      </div>
    </div>
  );
}

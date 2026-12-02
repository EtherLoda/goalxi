'use client';

/**
 * usePlayerDrag — shared drag wiring for draggable player cards in the
 * tactics editor. The pitch and bench slots read the same MIME type
 * (`application/x-goalxi-player`) to identify which player is being
 * dropped, so any card that wants to participate in drag-and-drop must
 * call this hook.
 *
 * Used by `roster/RosterPlayerCard.tsx`, `roster/DetailedRosterPlayerCard.tsx`,
 * and `pitch/PlayerMarker.tsx` (pitch + bench).
 */
import { useCallback, useRef, useState } from 'react';
import type { RefObject, DragEvent } from 'react';
import type { PositionKey } from '../types';

export const PLAYER_DRAG_MIME = 'application/x-goalxi-player';
export const PLAYER_DRAG_SOURCE_MIME = 'application/x-goalxi-source';

export interface PlayerDragPreview {
  initials: string;
  isGoalkeeper?: boolean;
}

const DRAG_GHOST_SIZE = 52;

/**
 * Renders a unified 52px circular pitch-avatar ghost for native HTML5 drag,
 * matching `PlayerMarker` regardless of whether the drag started from the
 * compact roster, detailed roster, pitch, or bench.
 *
 * Uses `position: absolute; left: -9999px; top: 0` (NOT `position: fixed`
 * off-viewport, which Chromium clips to an empty drag bitmap) and cleans up
 * via `setTimeout(..., 0)` so the browser finishes snapshotting the node.
 */
function attachPlayerDragImage(
  e: DragEvent<HTMLElement>,
  preview: PlayerDragPreview,
): void {
  if (typeof document === 'undefined' || !document.body) return;
  const ghost = document.createElement('div');
  ghost.textContent = preview.initials;
  const isGk = Boolean(preview.isGoalkeeper);
  Object.assign(ghost.style, {
    position: 'absolute',
    top: '0px',
    left: '-9999px',
    width: `${DRAG_GHOST_SIZE}px`,
    height: `${DRAG_GHOST_SIZE}px`,
    boxSizing: 'border-box',
    borderRadius: '9999px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontFamily: 'var(--font-headline, system-ui, sans-serif)',
    fontSize: '16px',
    fontWeight: '800',
    lineHeight: '1',
    letterSpacing: '0.025em',
    textTransform: 'uppercase',
    border: isGk ? '2px solid #e9c349' : '2px solid #00e479',
    backgroundColor: isGk ? '#2b2611' : '#0d2b20',
    color: isGk ? '#e9c349' : '#00e479',
    pointerEvents: 'none',
    zIndex: '9999',
  } satisfies Partial<CSSStyleDeclaration>);

  document.body.appendChild(ghost);
  try {
    e.dataTransfer.setDragImage(ghost, DRAG_GHOST_SIZE / 2, DRAG_GHOST_SIZE / 2);
  } catch {
    // Some browsers (older Safari, certain test environments) throw
    // on setDragImage. Fall back to the default preview silently.
  }

  setTimeout(() => {
    ghost.remove();
  }, 0);
}

export interface UsePlayerDragOptions {
  /** Called after the drag-data has been set (parent tracks drag state). */
  onStart?: (e: DragEvent<HTMLElement>) => void;
  /** Called when the drag ends (success or cancel). */
  onEnd?: () => void;
  /** Source pitch/bench slot when dragging from a slot (null for roster). */
  sourceSlot?: PositionKey | null;
  /**
   * Unified circular avatar ghost shown while dragging. When supplied, takes
   * precedence over `dragImageRef` so every drag source shares one preview.
   */
  preview?: PlayerDragPreview;
  /**
   * Optional ref to the element to use as the native drag image. When
   * supplied, the browser shows only this element (e.g. the avatar)
   * while dragging instead of the whole card. The ref must point to an
   * element already in the DOM at drag time.
   */
  dragImageRef?: RefObject<HTMLElement | null>;
  /**
   * Optional x/y offsets for the drag image (defaults to the element's
   * center so the avatar snaps under the cursor).
   */
  dragImageOffset?: { x: number; y: number };
}

export interface UsePlayerDragResult {
  onDragStart: (e: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
}

export function usePlayerDrag(
  playerId: number,
  options: UsePlayerDragOptions = {},
): UsePlayerDragResult {
  const { onStart, onEnd, sourceSlot, preview, dragImageRef, dragImageOffset } = options;
  return {
    onDragStart: (e) => {
      e.dataTransfer.setData(PLAYER_DRAG_MIME, String(playerId));
      // Also set `text/plain` so browsers/WebViews that require a standard
      // MIME payload to initiate a native drag session always allow the drag.
      e.dataTransfer.setData('text/plain', String(playerId));
      if (sourceSlot) {
        e.dataTransfer.setData(PLAYER_DRAG_SOURCE_MIME, sourceSlot);
      }
      e.dataTransfer.effectAllowed = 'move';
      if (preview) {
        attachPlayerDragImage(e, preview);
      } else {
        const img = dragImageRef?.current;
        if (img) {
          const rect = img.getBoundingClientRect();
          const offsetX = dragImageOffset?.x ?? rect.width / 2;
          const offsetY = dragImageOffset?.y ?? rect.height / 2;
          try {
            e.dataTransfer.setDragImage(img, offsetX, offsetY);
          } catch {
            // Some browsers (older Safari, certain test environments) throw
            // on setDragImage. Fall back to the default preview silently.
          }
        }
      }
      onStart?.(e);
    },
    onDragEnd: () => {
      onEnd?.();
    },
  };
}

// ============================================================================
// Editor-level drag state
// ============================================================================

export interface EditorDragState {
  /** True between dragstart and dragend, whichever card started it. */
  isDragging: boolean;
  /** Synchronous getter for the source slot (null when dragged from roster). */
  getDraggingFrom: () => PositionKey | null;
  startFromSlot: (slot: PositionKey) => void;
  startFromRoster: (playerId: number) => void;
  end: () => void;
  /** Clear without a real dragend — see the note on `reset`. */
  reset: () => void;
}

/**
 * Holds the drag state for the whole editor.
 *
 * Important Chromium quirk: mutating React state synchronously inside
 * `dragstart` (which re-renders the dragged element or its ancestors before
 * Blink commits the native drag session) can immediately abort the drag.
 * Therefore `draggingFromRef` is updated synchronously so drops always see the
 * exact source slot, while the visual `isDragging` state update is deferred to
 * the next animation frame (and cancelled if `end`/`reset` fires first).
 */
export function useEditorDrag(): EditorDragState {
  const [isDragging, setIsDragging] = useState(false);
  const draggingFromRef = useRef<PositionKey | null>(null);
  const rafRef = useRef<number | null>(null);

  const scheduleDraggingOn = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (typeof requestAnimationFrame === 'function') {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setIsDragging(true);
      });
    } else {
      setIsDragging(true);
    }
  }, []);

  const startFromSlot = useCallback(
    (slot: PositionKey) => {
      draggingFromRef.current = slot;
      scheduleDraggingOn();
    },
    [scheduleDraggingOn],
  );

  const startFromRoster = useCallback(() => {
    draggingFromRef.current = null;
    scheduleDraggingOn();
  }, [scheduleDraggingOn]);

  const reset = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    draggingFromRef.current = null;
    setIsDragging(false);
  }, []);

  const getDraggingFrom = useCallback(() => draggingFromRef.current, []);

  return {
    isDragging,
    getDraggingFrom,
    startFromSlot,
    startFromRoster,
    end: reset,
    reset,
  };
}

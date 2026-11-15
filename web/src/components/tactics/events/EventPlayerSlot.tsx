"use client";

/**
 * EventPlayerSlot — one drop target inside a tactical-change card.
 *
 * It is the target half of the drag model the pitch and bench already speak:
 * every draggable player card writes its id under
 * `application/x-goalxi-player` (see `shared/usePlayerDrag.ts`), and this card
 * reads the same MIME type on drop. That is why a manager can drag a starter
 * straight off the pitch onto the 出 slot and a substitute off the bench onto
 * the 入 slot without opening a search popover first.
 *
 * The parent decides *which* player is legal for the slot (a starter can only
 * leave, a bench player can only come on) and simply does not forward an
 * illegal drop, so this component stays a dumb target.
 */
import { AppIcon } from "@/components/icons/AppIcon";
import React, { useState } from "react";
import type { Player } from "@/lib/api";
import { PLAYER_DRAG_MIME } from "../shared/usePlayerDrag";

interface EventPlayerSlotProps {
  /** 出 / 入, shown under the card. */
  label: string;
  player: Player | null;
  /** Placeholder copy shown in the empty card. */
  placeholder: string;
  /** Accent for the filled card: red for 出, green for 入. */
  tone: "out" | "in";
  disabled: boolean;
  /** Omitted when no legal player exists for this slot yet (e.g. empty bench). */
  onDropPlayer?: (playerId: number) => void;
  onClear: () => void;
  clearAriaLabel: string;
  testId: string;
}

const TONE = {
  out: {
    ring: "border-red-400/40",
    avatar: "bg-red-400/15 text-red-300",
    chip: "text-red-300/90",
  },
  in: {
    ring: "border-primary/40",
    avatar: "bg-primary/15 text-primary",
    chip: "text-primary",
  },
} as const;

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2)
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  return name.trim().slice(0, 2);
}

export function EventPlayerSlot({
  label,
  player,
  placeholder,
  tone,
  disabled,
  onDropPlayer,
  onClear,
  clearAriaLabel,
  testId,
}: EventPlayerSlotProps) {
  const [isOver, setIsOver] = useState(false);
  const palette = TONE[tone];

  const handleDragOver = (e: React.DragEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (!isOver) setIsOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.stopPropagation();
    setIsOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    setIsOver(false);
    const droppedId = e.dataTransfer.getData(PLAYER_DRAG_MIME);
    if (droppedId && onDropPlayer) onDropPlayer(Number(droppedId));
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-testid={testId}
      className={`relative flex min-h-[96px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 transition-colors duration-quick ${
        player
          ? `border-solid ${palette.ring} bg-surface-container/60`
          : isOver
            ? "border-2 border-dashed border-primary bg-primary/10"
            : "border border-dashed border-white/15 bg-white/[0.02]"
      }`}
    >
      {player ? (
        <>
          <span
            className={`flex h-9 w-9 items-center justify-center rounded-full font-label text-label font-bold ${palette.avatar}`}
            aria-hidden
          >
            {initialsOf(player.name)}
          </span>
          <span
            className="max-w-full truncate font-body text-label text-on-surface"
            title={player.name}
          >
            {player.name}
          </span>
          <span
            className={`font-label text-kicker font-bold uppercase tracking-widest ${palette.chip}`}
          >
            {label}
          </span>
          <button
            type="button"
            onClick={onClear}
            disabled={disabled}
            aria-label={clearAriaLabel}
            className="absolute right-1 top-1 rounded p-0.5 text-outline transition hover:bg-white/10 hover:text-error disabled:opacity-40"
          >
            <AppIcon name="close" className="text-kicker" />
          </button>
        </>
      ) : (
        <>
          <AppIcon name="person_add" className="text-base text-outline" />
          <span className="text-center font-body text-kicker leading-tight text-on-surface-variant/70">
            {placeholder}
          </span>
          <span className="font-label text-kicker font-bold uppercase tracking-widest text-outline">
            {label}
          </span>
        </>
      )}
    </div>
  );
}

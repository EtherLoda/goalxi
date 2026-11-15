"use client";

import React, { useRef } from "react";
import { useTranslations } from "next-intl";
import type { Player } from "@/lib/api";
import { PlayerInjuryIcon } from "@/components/player/PlayerInjuryIcon";
import { SpecialtyIcon } from "@/components/player/SpecialtyIcon";
import { formTier } from "@/lib/condition-tone";
import { usePlayerDrag } from "../shared/usePlayerDrag";

interface RosterPlayerCardProps {
  player: Player;
  isAssigned: boolean;
  /**
   * The value of the skill the roster is currently sorted by. Present only for
   * a skill sort: the row is name-only otherwise, and a sort whose ordering
   * cannot be checked is a sort nobody trusts.
   */
  metric?: { label: string; value: number };
  /** True when the pitch marker for this player is the selected one. */
  isSelected?: boolean;
  onSelect?: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}

function formDots(form: number): number {
  return Math.max(0, Math.min(5, Math.round(form)));
}

/**
 * Compact roster row (`density = 'compact'`).
 *
 * One line per player: the name, the specialty glyph (when they have one), the
 * injury marker and the five form dots — plus the sorted skill's value while a
 * skill sort is active. The initials avatar, the stamina bars and the overall
 * rating the old card carried are gone — with 17+ names in a 380px rail the
 * vertical space is what lets a manager scan the whole bench without scrolling,
 * and those figures are still one toggle away in the detailed card.
 *
 * The row itself is both the drag source and the native drag ghost: with the
 * avatar gone there is no small element left to lift, and dragging the whole
 * row reads better than the browser's default snapshot of it.
 *
 * Form is disclosed as a band (the dots plus their `aria-label`), never as the
 * 0–5.99 number behind them.
 */
export function RosterPlayerCard({
  player,
  isAssigned,
  metric,
  isSelected = false,
  onSelect,
  onDragStart,
  onDragEnd,
}: RosterPlayerCardProps) {
  const t = useTranslations();
  const rowRef = useRef<HTMLDivElement>(null);
  const drag = usePlayerDrag(player.id, {
    onStart: onDragStart,
    onEnd: onDragEnd,
    dragImageRef: rowRef,
  });

  const filled = formDots(player.form);
  const formLabel = t(`squad.formTier.${formTier(player.form)}`);

  // Selection uses the same neutral ring as the pitch marker — primary is the
  // "you can drop here" colour, so borrowing it for "this is selected" would
  // make the rail lie about what can be done.
  const tone = isSelected
    ? "border-on-surface/40 bg-white/[0.08] ring-1 ring-on-surface/40"
    : isAssigned
      ? // A left edge marks "already on the pitch": the roster is one sorted
        // list now, so that has to be readable without a divider.
        "border-white/[0.06] border-l-2 border-l-primary/50 bg-white/[0.02]"
      : "border-white/[0.06] hover:border-primary/30 hover:bg-surface-container-high";

  return (
    <div
      ref={rowRef}
      draggable
      onDragStart={drag.onDragStart}
      onDragEnd={drag.onDragEnd}
      onClick={onSelect}
      role="button"
      tabIndex={0}
      aria-pressed={isSelected}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onSelect?.();
      }}
      className={`group flex cursor-grab items-center gap-tight rounded-lg border px-tight py-1.5 transition-colors duration-quick active:cursor-grabbing ${tone} ${
        isAssigned && !isSelected ? "opacity-60" : ""
      }`}
      data-player-id={player.id}
      data-testid={`roster-player-${player.id}`}
    >
      <span className="min-w-0 flex-1 truncate font-body text-sm text-on-surface">
        {player.name}
      </span>
      {/* Only rendered when the player actually has one — a column of "—"
          placeholders would cost the same width and say nothing. The tooltip
          opens downward because this list scrolls. */}
      {player.coreSpecialty ? (
        <SpecialtyIcon
          code={player.coreSpecialty}
          tier={player.coreSpecialtyTier}
          size="sm"
          tooltipSide="bottom"
        />
      ) : null}
      {metric && (
        <span
          title={metric.label}
          className="shrink-0 font-label text-kicker tabular-nums text-on-surface-variant"
        >
          {metric.value}
        </span>
      )}
      <PlayerInjuryIcon player={player} />
      <span
        role="img"
        aria-label={formLabel}
        title={formLabel}
        className="flex shrink-0 items-center gap-[3px]"
      >
        {Array.from({ length: 5 }).map((_, i) => (
          <span
            key={i}
            className={`h-1.5 w-1.5 rounded-full ${i < filled ? "bg-primary" : "bg-outline-variant/30"}`}
          />
        ))}
      </span>
    </div>
  );
}

"use client";

import React from "react";
import { useLocale } from "next-intl";
import type { Player } from "@/lib/api";
import { FormDots, StaminaBattery } from "@/components/player/ConditionMeters";
import { PlayerCardBadges } from "@/components/player/PlayerCardBadges";
import { PlayerInjuryIcon } from "@/components/player/PlayerInjuryIcon";
import { PositionChip } from "@/components/player/PositionChip";
import { SpecialtyIcon } from "@/components/player/SpecialtyIcon";
import { conditionLabel } from "@/lib/condition-tone";
import { displayPlayerName, playerInitials } from "@/lib/player-name";
import { usePlayerDrag } from "../shared/usePlayerDrag";

interface RosterPlayerCardProps {
  player: Player;
  isAssigned: boolean;
  /** True when the player is suspended and cannot be picked for this match. */
  disabled?: boolean;
  /**
   * The value of the skill the roster is currently sorted by. Present only for
   * a skill sort: the row is name-only otherwise, and a sort whose ordering
   * cannot be checked is a sort nobody trusts.
   */
  metric?: { label: string; value: number };
  /** True when the pitch marker for this player is the selected one. */
  isSelected?: boolean;
  isYouth?: boolean;
  tooltipSide?: "top" | "bottom";
  onSelect?: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
}

export function RosterPlayerCard({
  player,
  isAssigned,
  disabled = false,
  metric,
  isSelected = false,
  isYouth = false,
  tooltipSide = "bottom",
  onSelect,
  onDragStart,
  onDragEnd,
}: RosterPlayerCardProps) {
  const locale = useLocale();
  const initials = playerInitials(player.name, player.latinName);
  const drag = usePlayerDrag(player.id, {
    onStart: onDragStart,
    onEnd: onDragEnd,
    preview: { initials, isGoalkeeper: player.isGoalkeeper },
  });

  const formLabel = conditionLabel(player.form, locale);
  const staminaLabel = conditionLabel(player.stamina, locale);
  const positionCode = player.isGoalkeeper ? "GK" : (player.position ?? null);

  // Selection uses the same neutral ring as the pitch marker — primary is the
  // "you can drop here" colour, so borrowing it for "this is selected" would
  // make the rail lie about what can be done.
  const tone = disabled
    ? "border-white/[0.04] bg-white/[0.01] opacity-45"
    : isSelected
      ? "border-on-surface/40 bg-white/[0.08] ring-1 ring-on-surface/40"
      : isAssigned
        ? // A left edge marks "already on the pitch": the roster is one sorted
          // list now, so that has to be readable without a divider.
          "border-white/[0.06] border-l-2 border-l-primary/50 bg-white/[0.02]"
        : "border-white/[0.06] hover:border-primary/30 hover:bg-surface-container-high";

  return (
    <div
      draggable={!disabled}
      onDragStart={disabled ? undefined : drag.onDragStart}
      onDragEnd={disabled ? undefined : drag.onDragEnd}
      onClick={disabled ? undefined : onSelect}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      aria-pressed={!disabled && isSelected}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onSelect?.();
      }}
      className={`group flex items-center gap-tight rounded-lg border px-tight py-1.5 transition-colors duration-quick ${
        disabled ? "cursor-not-allowed" : "cursor-grab active:cursor-grabbing"
      } ${tone} ${!disabled && isAssigned && !isSelected ? "opacity-60" : ""}`}
      data-player-id={player.id}
      data-testid={`roster-player-${player.id}`}
    >
      <div
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-headline text-[10px] font-extrabold leading-none ${
          player.isGoalkeeper
            ? "border border-tertiary/40 bg-tertiary/15 text-tertiary"
            : "border border-primary/40 bg-primary/15 text-primary"
        }`}
      >
        {initials}
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="truncate font-body text-sm text-on-surface">
          {displayPlayerName(player, locale)}
        </span>
        {player.shirtNumber != null ? (
          <span className="shrink-0 font-headline text-[11px] font-bold tabular-nums text-on-surface-variant">
            #{player.shirtNumber}
          </span>
        ) : null}
        {positionCode ? <PositionChip code={positionCode} size="xs" /> : null}
      </div>
      {/* Only rendered when the player actually has one — a column of "—"
          placeholders would cost the same width and say nothing. The tooltip
          opens downward because this list scrolls. */}
      {player.coreSpecialty ? (
        <SpecialtyIcon
          code={player.coreSpecialty}
          tier={player.coreSpecialtyTier}
          size="sm"
          tooltipSide={tooltipSide}
          tooltipAlign={isYouth ? "right" : "center"}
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
      {!isYouth && (
        <>
          <PlayerCardBadges player={player} tooltipSide="bottom" />
          <FormDots
            value={player.form}
            orientation="horizontal"
            dotSize={6.5}
            label={formLabel}
            title={formLabel}
          />
          <StaminaBattery
            value={player.stamina}
            orientation="horizontal"
            label={`${staminaLabel} (${player.stamina}/8)`}
            title={staminaLabel}
          />
        </>
      )}
    </div>
  );
}

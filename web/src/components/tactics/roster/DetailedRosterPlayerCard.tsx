"use client";

/**
 * DetailedRosterPlayerCard — "PlayerStatsCard" style card used by the
 * tactics editor when the user picks `density = 'detailed'`. Renders the
 * 4-category skill grid (physical · technical · mental · setPieces) using
 * the same `SkillBar` / color tokens as `components/player/PlayerStatsCard`.
 *
 * Visual differs from PlayerStatsCard on purpose: this card slots into the
 * tactics editor's right-rail (~360px wide) and intentionally omits the
 * PWI/STA/FRM/EXP gauges and the `condition`/`experience` fields to keep
 * each row scannable when 17+ players are listed.
 */
import React from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Player } from "@/lib/api";
import { displayPlayerName, playerInitials } from "@/lib/player-name";
import { FormDots, StaminaBattery } from "@/components/player/ConditionMeters";
import { SkillBar } from "@/components/player/PlayerStatsCard";
import { PlayerCardBadges } from "@/components/player/PlayerCardBadges";
import { PositionChip } from "@/components/player/PositionChip";
import { SpecialtyIcon } from "@/components/player/SpecialtyIcon";
import {
  CATEGORY_BARS,
  CATEGORY_COLORS,
  SKILL_CATEGORIES,
  type SkillCategory,
  formatSkillLabel,
  getCategoryName,
} from "@/components/player/skill-display";
import { conditionLabel } from "@/lib/condition-tone";
import { usePlayerDrag } from "../shared/usePlayerDrag";

interface DetailedRosterPlayerCardProps {
  player: Player;
  isAssigned?: boolean;
  /** True when the player is suspended and cannot be picked for this match. */
  disabled?: boolean;
  /** True when the pitch marker for this player is the selected one. */
  isSelected?: boolean;
  onSelect?: () => void;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: (e: React.DragEvent) => void;
}

export function DetailedRosterPlayerCard({
  player,
  isAssigned = false,
  disabled = false,
  isSelected = false,
  onSelect,
  onDragStart,
  onDragEnd,
}: DetailedRosterPlayerCardProps) {
  const locale = useLocale();
  const safeLocale: "en" | "zh" = locale === "zh" ? "zh" : "en";
  const tCommon = useTranslations("common");
  const initials = playerInitials(player.name, player.latinName);
  const positionCode = player.isGoalkeeper ? "GK" : (player.position ?? null);

  const drag = usePlayerDrag(player.id, {
    onStart: onDragStart,
    onEnd: onDragEnd ? () => onDragEnd({} as React.DragEvent) : undefined,
    preview: { initials, isGoalkeeper: player.isGoalkeeper },
  });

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
      className={`group relative flex flex-col gap-2.5 rounded-xl border bg-surface-container p-3 transition ${
        disabled
          ? "cursor-not-allowed border-outline-variant/20 opacity-45"
          : isSelected
            ? "cursor-grab active:cursor-grabbing border-on-surface/40 bg-white/[0.06] ring-1 ring-on-surface/30"
            : isAssigned
              ? "cursor-grab active:cursor-grabbing border-outline-variant/20 opacity-60 grayscale"
              : "cursor-grab active:cursor-grabbing border-outline-variant/40 hover:border-primary/60 hover:bg-surface-container-high"
      }`}
      data-player-id={player.id}
      data-testid={`roster-player-detailed-${player.id}`}
    >
      {/* Header — avatar, name, position, overall, stamina/form bars */}
      <div className="flex items-center gap-2.5">
        <div
          className={`w-9 h-9 rounded-lg flex items-center justify-center font-headline font-extrabold text-kicker shrink-0 ${
            player.isGoalkeeper
              ? "bg-tertiary/15 border border-tertiary/40 text-tertiary"
              : "bg-primary/15 border border-primary/40 text-primary"
          }`}
        >
          {initials}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 font-headline font-bold text-sm text-on-surface">
            <span className="truncate">{displayPlayerName(player, locale)}</span>
            {player.shirtNumber != null ? (
              <span className="shrink-0 font-headline text-label font-bold tabular-nums text-on-surface-variant">
                #{player.shirtNumber}
              </span>
            ) : null}
            <PlayerCardBadges player={player} tooltipSide="bottom" />
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-1.5 font-label text-kicker tracking-widest uppercase text-outline">
            {positionCode ? (
              <>
                <PositionChip code={positionCode} size="xs" />
                <span aria-hidden>·</span>
              </>
            ) : null}
            {/* Age to the day: two 27-year-olds are months apart in development,
                and the season turns over in weeks, so the day count matters
                here more than the year does. */}
            <span className="tabular-nums normal-case tracking-normal whitespace-nowrap">
              {tCommon("ageFormat", { y: player.age, d: player.ageDays })}
            </span>
            {player.coreSpecialty ? (
              <SpecialtyIcon
                code={player.coreSpecialty}
                tier={player.coreSpecialtyTier}
                size="sm"
                tooltipSide="bottom"
              />
            ) : null}
          </div>
        </div>
        <div className="text-right shrink-0 flex flex-col items-end gap-1">
          <div className="font-headline font-black text-lg text-primary leading-none">
            {player.overall}
          </div>
          {/* Form — 4 half-step dots scaled from 0-8 */}
          <FormDots
            value={player.form}
            orientation="horizontal"
            dotSize={7}
            label={conditionLabel(player.form, locale)}
            title={conditionLabel(player.form, locale)}
          />
          {/* Stamina — horizontal battery scaled from 0-8 */}
          <StaminaBattery
            value={player.stamina}
            orientation="horizontal"
            label={`${conditionLabel(player.stamina, locale)} (${player.stamina}/8)`}
            title={conditionLabel(player.stamina, locale)}
          />
        </div>
      </div>

      {/* Skills — 2-column grid, one column per (category × 2) */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-outline-variant/30 pt-2.5">
        {SKILL_CATEGORIES.map((cat) => (
          <SkillCategoryGroup
            key={cat}
            cat={cat}
            currentSkills={player.currentSkills}
            potentialSkills={player.potentialSkills}
            locale={safeLocale}
          />
        ))}
      </div>
    </div>
  );
}

interface SkillCategoryGroupProps {
  cat: SkillCategory;
  currentSkills: Player["currentSkills"] | undefined;
  potentialSkills: Player["potentialSkills"] | undefined;
  locale: "en" | "zh";
}

function SkillCategoryGroup({
  cat,
  currentSkills,
  potentialSkills,
  locale,
}: SkillCategoryGroupProps) {
  const entries = Object.entries(currentSkills?.[cat] ?? {});
  if (entries.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <span
          className={`w-1 h-3 rounded-full ${CATEGORY_BARS[cat]}`}
          aria-hidden
        />
        <span className="text-kicker font-black uppercase tracking-widest text-on-surface-variant">
          {getCategoryName(cat, locale)}
        </span>
      </div>
      <div className="space-y-1">
        {entries.map(([skill, value]) => {
          const current = value ?? 0;
          const potentialMap = potentialSkills?.[cat] as
            | Record<string, number>
            | undefined;
          const potential = potentialMap?.[skill] ?? current;
          return (
            <SkillBar
              key={skill}
              label={formatSkillLabel(skill, locale)}
              current={current}
              potential={potential}
              colorClass={CATEGORY_COLORS[cat]}
              barClass={CATEGORY_BARS[cat]}
            />
          );
        })}
      </div>
    </div>
  );
}

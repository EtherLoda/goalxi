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
import { AppIcon } from "@/components/icons/AppIcon";
import React, { useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Player } from "@/lib/api";
import { displayPlayerName, playerInitials } from "@/lib/player-name";
import { SkillBar } from "@/components/player/PlayerStatsCard";
import { SpecialtyIcon } from "@/components/player/SpecialtyIcon";
import {
  CATEGORY_BARS,
  CATEGORY_COLORS,
  SKILL_CATEGORIES,
  type SkillCategory,
  formatSkillLabel,
  getCategoryName,
} from "@/components/player/skill-display";
import { conditionDots } from "@/lib/condition-tone";
import { usePlayerDrag } from "../shared/usePlayerDrag";

interface DetailedRosterPlayerCardProps {
  player: Player;
  isAssigned?: boolean;
  /** True when the pitch marker for this player is the selected one. */
  isSelected?: boolean;
  onSelect?: () => void;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: (e: React.DragEvent) => void;
}

export function DetailedRosterPlayerCard({
  player,
  isAssigned = false,
  isSelected = false,
  onSelect,
  onDragStart,
  onDragEnd,
}: DetailedRosterPlayerCardProps) {
  const locale = useLocale();
  const safeLocale: "en" | "zh" = locale === "zh" ? "zh" : "en";
  const tCommon = useTranslations("common");
  const avatarRef = useRef<HTMLDivElement>(null);

  const drag = usePlayerDrag(player.id, {
    onStart: onDragStart,
    onEnd: onDragEnd ? () => onDragEnd({} as React.DragEvent) : undefined,
    dragImageRef: avatarRef,
  });

  return (
    <div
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
      className={`group relative flex cursor-grab flex-col gap-2.5 rounded-xl border bg-surface-container p-3 transition active:cursor-grabbing ${
        isSelected
          ? "border-on-surface/40 bg-white/[0.06] ring-1 ring-on-surface/30"
          : isAssigned
            ? "border-outline-variant/20 opacity-60 grayscale"
            : "border-outline-variant/40 hover:border-primary/60 hover:bg-surface-container-high"
      }`}
      data-player-id={player.id}
      data-testid={`roster-player-detailed-${player.id}`}
    >
      {/* Header — avatar, name, position, overall, stamina/form bars */}
      <div className="flex items-center gap-2.5">
        <div
          ref={avatarRef}
          className={`w-9 h-9 rounded-lg flex items-center justify-center font-headline font-extrabold text-kicker shrink-0 ${
            player.isGoalkeeper
              ? "bg-tertiary/15 border border-tertiary/40 text-tertiary"
              : "bg-primary/15 border border-primary/40 text-primary"
          }`}
        >
          {playerInitials(player.name, player.latinName)}
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-headline font-bold text-sm text-on-surface truncate">
            {displayPlayerName(player, locale)}
          </div>
          <div className="flex min-w-0 items-center gap-1.5 font-label text-kicker tracking-widest uppercase text-outline">
            <span className="truncate">{player.position}</span>
            <span aria-hidden>·</span>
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
        <div className="text-right shrink-0 flex flex-col items-end gap-0.5">
          <div className="font-headline font-black text-lg text-primary leading-none">
            {player.overall}
          </div>
          {/* Form — 5 dots scaled from 1-8 condition tier */}
          <div className="flex items-center gap-0.5 justify-end">
            {Array.from({ length: 5 }).map((_, i) => (
              <span
                key={i}
                className={`w-1.5 h-1.5 rounded-full ${
                  i < conditionDots(player.form)
                    ? "bg-primary"
                    : "bg-outline-variant/30"
                }`}
                aria-label="form"
              />
            ))}
          </div>
          {/* Stamina — 5 bars scaled from 1-8 condition tier */}
          <div className="flex items-center gap-0.5 justify-end">
            <AppIcon name="bolt" className="text-kicker text-outline" />
            <div className="flex gap-0.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <span
                  key={i}
                  className={`w-1 h-2 rounded-sm ${
                    i < conditionDots(player.stamina)
                      ? "bg-positive"
                      : "bg-outline-variant/30"
                  }`}
                  aria-label={`stamina ${player.stamina}`}
                />
              ))}
            </div>
          </div>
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

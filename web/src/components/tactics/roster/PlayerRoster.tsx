"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import React, { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { Player } from "@/lib/api";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import { SquadSortMenu } from "@/components/squad/SquadSortMenu";
import {
  DEFAULT_SQUAD_SORT,
  findSortOption,
  sortSquad,
  type SquadSort,
} from "@/components/squad/squad-sort";
import { skillValue, sortedSkill } from "./roster-sort";
import { RosterPlayerCard } from "./RosterPlayerCard";
import { DetailedRosterPlayerCard } from "./DetailedRosterPlayerCard";

export type RosterDensity = "compact" | "detailed";

interface PlayerRosterProps {
  players: Player[];
  assignedPlayerIds: Set<number>;
  /** When true (official senior matches), suspended players cannot be picked. */
  enforceSuspensions?: boolean;
  density?: RosterDensity;
  onDensityChange?: (density: RosterDensity) => void;
  /**
   * Two-way selection with the pitch: picking a marker up there selects the
   * card here (and scrolls it into view), picking a card rings the marker.
   */
  selectedPlayerId?: number | null;
  onSelectPlayer?: (playerId: number) => void;
  onDragStart: (playerId: number) => void;
  onDragEnd: () => void;
}

export function PlayerRoster({
  players,
  assignedPlayerIds,
  enforceSuspensions = true,
  density = "compact",
  onDensityChange,
  selectedPlayerId = null,
  onSelectPlayer,
  onDragStart,
  onDragEnd,
}: PlayerRosterProps) {
  const t = useTranslations("tactics.roster");
  const tDensity = useTranslations("tactics.roster.density");
  // The roster sorts by the squad page's dimensions (see roster-sort.ts), so
  // the menu, the labels and the ordering rules are literally the same ones.
  const tSquad = useTranslations("squad");
  const [sort, setSort] = useState<SquadSort>(DEFAULT_SQUAD_SORT);

  // One ordering for the whole squad. Splitting into "available" and "on the
  // pitch" lists first made every sort apply inside a group only — the eleven
  // starters reappeared at the bottom of the rail in whatever order the group
  // happened to be in. Assigned rows are still marked (dimmed), just not moved.
  const ordered = sortSquad(players, sort);
  const isSuspended = (p: Player) =>
    enforceSuspensions && (p.suspendedMatches ?? 0) > 0;
  const onPitchCount = players.filter((p) =>
    assignedPlayerIds.has(p.id),
  ).length;
  const availableCount = players.filter(
    (p) => !assignedPlayerIds.has(p.id) && !isSuspended(p),
  ).length;
  const isDetailed = density === "detailed";
  // A skill sort prints that skill's value on every row — otherwise "why is
  // this player above that one?" is invisible in a name-only row.
  const activeSkill = sortedSkill(sort.key);
  const metricLabel = tSquad(
    findSortOption(sort.key)?.labelKey ?? "sort.overall",
  );
  const listRef = useRef<HTMLDivElement>(null);

  // Bring the selected card to the middle of the rail when the selection came
  // from the pitch, and glide there instead of jumping: the card can be twenty
  // rows away, and a jump leaves no clue about which way it went. Deliberately
  // not scrollIntoView — that also scrolls the page on mobile, and this list is
  // the only thing that should move.
  useEffect(() => {
    if (selectedPlayerId === null) return;
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(
      '[data-player-id="' + selectedPlayerId + '"]',
    );
    if (!list || !row) return;
    const listBox = list.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    // Centre the row, letting the browser clamp at the two ends.
    const delta =
      rowBox.top - listBox.top - (listBox.height - rowBox.height) / 2;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof list.scrollTo === "function") {
      list.scrollTo({
        top: list.scrollTop + delta,
        behavior: reduced ? "auto" : "smooth",
      });
    } else {
      list.scrollTop += delta;
    }
  }, [selectedPlayerId, density, sort]);

  return (
    <GlassPanel
      size="md"
      className="flex max-h-[calc(100vh-9.5rem)] flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between mb-3 gap-2">
        <KickerLabel>{t("title")}</KickerLabel>
        <div className="flex items-center gap-2">
          <span className="font-label text-kicker text-outline">
            {availableCount} {t("available")} · {onPitchCount} {t("onPitch")}
          </span>
          {onDensityChange && (
            <div
              role="group"
              aria-label={tDensity("label")}
              className="inline-flex p-0.5 rounded-lg bg-surface-container-highest"
            >
              <DensityButton
                active={!isDetailed}
                onClick={() => onDensityChange("compact")}
                ariaLabel={tDensity("compactAria")}
                icon="view_module"
              />
              <DensityButton
                active={isDetailed}
                onClick={() => onDensityChange("detailed")}
                ariaLabel={tDensity("detailedAria")}
                icon="view_list"
              />
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center justify-end mb-2">
        <SquadSortMenu sort={sort} onChange={setSort} />
      </div>
      {/* Rows are one line each in compact density, so they pack almost
          touching; the detailed cards need room for their skill grid. */}
      <div
        ref={listRef}
        className={`${isDetailed ? "space-y-2" : "space-y-0.5"} mt-2 flex-1 overflow-y-auto pr-1 min-h-0`}
      >
        {ordered.length === 0 && (
          <div className="text-center text-outline py-8 font-label text-xs uppercase tracking-widest">
            {t("empty")}
          </div>
        )}
        {ordered.map((p) => {
          const isAssigned = assignedPlayerIds.has(p.id);
          const suspended = isSuspended(p);
          return isDetailed ? (
            <DetailedRosterPlayerCard
              key={p.id}
              player={p}
              isAssigned={isAssigned}
              disabled={suspended}
              isSelected={!suspended && selectedPlayerId === p.id}
              onSelect={() => {
                if (!suspended) onSelectPlayer?.(p.id);
              }}
              onDragStart={() => {
                if (!suspended) onDragStart(p.id);
              }}
              onDragEnd={onDragEnd}
            />
          ) : (
            <RosterPlayerCard
              key={p.id}
              player={p}
              isAssigned={isAssigned}
              disabled={suspended}
              isSelected={!suspended && selectedPlayerId === p.id}
              onSelect={() => {
                if (!suspended) onSelectPlayer?.(p.id);
              }}
              metric={
                activeSkill
                  ? { label: metricLabel, value: skillValue(p, activeSkill) }
                  : undefined
              }
              onDragStart={() => {
                if (!suspended) onDragStart(p.id);
              }}
              onDragEnd={onDragEnd}
            />
          );
        })}
      </div>
    </GlassPanel>
  );
}

interface DensityButtonProps {
  active: boolean;
  onClick: () => void;
  ariaLabel: string;
  icon: "view_module" | "view_list";
}

function DensityButton({
  active,
  onClick,
  ariaLabel,
  icon,
}: DensityButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={active}
      className={`flex items-center justify-center w-6 h-6 rounded transition-colors duration-quick ${
        active
          ? "bg-primary text-on-primary"
          : "text-on-surface-variant hover:text-on-surface"
      }`}
    >
      <AppIcon name={icon} className="text-[14px] leading-none" />
    </button>
  );
}

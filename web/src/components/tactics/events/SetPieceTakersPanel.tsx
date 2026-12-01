"use client";

/**
 * SetPieceTakersPanel — designated free-kick (FK / corner) and penalty takers.
 *
 * Lives directly above `TacticalEventsPanel` inside the 球队指示 (instructions)
 * rail. Managers can drag any on-pitch outfield starter straight from the
 * pitch onto either slot; leaving a slot unassigned (or clearing it) falls
 * back to the best eligible on-pitch outfielder using the exact same formula
 * as `engine/src/engine/classes/Team.ts:getBestSetPieceTaker`.
 */
import React, { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { Player } from "@/lib/api";
import { AppIcon } from "@/components/icons/AppIcon";
import { GlassPanel } from "@/components/ui/GlassPanel";
import type { LineupMap, PitchSlot } from "../types";
import { PLAYER_DRAG_MIME } from "../shared/usePlayerDrag";

interface SetPieceTakersPanelProps {
  lineup: LineupMap;
  playersById: Map<number, Player>;
  freeKickTakerId: number | null;
  penaltyTakerId: number | null;
  disabled: boolean;
  onAssign: (role: "freeKick" | "penalty", playerId: number | null) => void;
  onInvalidDrop?: (reason: string) => void;
}

interface OnPitchCandidate {
  player: Player;
  slot: PitchSlot;
  freeKicks: number;
  penalties: number;
  finishing: number;
  passing: number;
  composure: number;
}

function readSetPieceSkills(player: Player): {
  freeKicks: number;
  penalties: number;
  finishing: number;
  passing: number;
  composure: number;
} {
  const sp = player.currentSkills?.setPieces;
  const tech = player.currentSkills?.technical as
    | { finishing?: number; passing?: number }
    | undefined;
  const mental = player.currentSkills?.mental;
  return {
    freeKicks: Math.round((sp?.freeKicks ?? 10) * 10) / 10,
    penalties: Math.round((sp?.penalties ?? 10) * 10) / 10,
    finishing: Math.round((tech?.finishing ?? 10) * 10) / 10,
    passing: Math.round((tech?.passing ?? 10) * 10) / 10,
    composure: Math.round((mental?.composure ?? 10) * 10) / 10,
  };
}

function pickBestCandidate(
  candidates: OnPitchCandidate[],
  role: "freeKick" | "penalty",
): OnPitchCandidate | null {
  if (candidates.length === 0) return null;
  let best = candidates[0];
  let bestScore = -Infinity;
  for (const c of candidates) {
    const score =
      role === "penalty"
        ? c.penalties * 0.55 + c.finishing * 0.25 + c.composure * 0.2
        : c.freeKicks * 0.6 +
          c.finishing * 0.15 +
          c.passing * 0.15 +
          c.composure * 0.1;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  }
  return name.trim().slice(0, 2);
}

interface TakerDropSlotProps {
  role: "freeKick" | "penalty";
  title: string;
  roleCaption: string;
  icon: "flag" | "sports_soccer";
  candidate: OnPitchCandidate | null;
  isManual: boolean;
  skillLabel: string | null;
  badgeLabel: string;
  emptyLabel: string;
  resetAriaLabel: string;
  disabled: boolean;
  onDropPlayer: (playerId: number) => void;
  onReset: () => void;
}

function TakerDropSlot({
  role,
  title,
  roleCaption,
  icon,
  candidate,
  isManual,
  skillLabel,
  badgeLabel,
  emptyLabel,
  resetAriaLabel,
  disabled,
  onDropPlayer,
  onReset,
}: TakerDropSlotProps) {
  const [isOver, setIsOver] = useState(false);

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
    if (droppedId) {
      onDropPlayer(Number(droppedId));
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-testid={`set-piece-slot-${role}`}
      className={`relative flex flex-col gap-2 rounded-xl border p-2.5 transition-colors duration-quick ${
        isOver
          ? "border-2 border-dashed border-primary bg-primary/10"
          : isManual
            ? "border-solid border-primary/50 bg-primary/[0.06]"
            : "border-dashed border-white/15 bg-white/[0.02]"
      }`}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <AppIcon
            name={icon}
            className={`text-sm shrink-0 ${
              isManual ? "text-primary" : "text-outline"
            }`}
          />
          <span className="truncate font-label text-label font-bold text-on-surface">
            {title}
          </span>
        </div>
        {isManual ? (
          <button
            type="button"
            onClick={onReset}
            disabled={disabled}
            aria-label={resetAriaLabel}
            title={resetAriaLabel}
            className="rounded p-0.5 text-outline transition hover:bg-white/10 hover:text-error disabled:opacity-40"
          >
            <AppIcon name="close" className="text-kicker" />
          </button>
        ) : null}
      </div>

      {candidate ? (
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-label text-label font-bold ${
              isManual
                ? "bg-primary/20 text-primary"
                : "bg-white/10 text-on-surface-variant"
            }`}
            aria-hidden
          >
            {initialsOf(candidate.player.name)}
          </span>
          <div className="min-w-0 flex-1">
            <div
              className="truncate font-body text-label font-semibold text-on-surface"
              title={candidate.player.name}
            >
              {candidate.player.name}
            </div>
            <div className="flex items-center gap-1.5 text-kicker text-outline tabular-nums">
              <span className="font-label font-bold uppercase">
                {candidate.slot}
              </span>
              {skillLabel ? (
                <span className="text-on-surface-variant">{skillLabel}</span>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-[34px] items-center justify-center text-center font-body text-kicker text-outline">
          {emptyLabel}
        </div>
      )}

      <div className="flex items-center justify-between gap-1 pt-0.5 border-t border-white/5">
        <span className="truncate font-label text-kicker uppercase tracking-wider text-outline">
          {roleCaption}
        </span>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 font-label text-kicker font-bold uppercase tracking-wider ${
            isManual
              ? "bg-primary/15 text-primary"
              : "bg-white/5 text-on-surface-variant"
          }`}
        >
          {badgeLabel}
        </span>
      </div>
    </div>
  );
}

export function SetPieceTakersPanel({
  lineup,
  playersById,
  freeKickTakerId,
  penaltyTakerId,
  disabled,
  onAssign,
  onInvalidDrop,
}: SetPieceTakersPanelProps) {
  const t = useTranslations("tactics.setPieceTakers");

  // Eligible on-pitch starters: non-GK pitch slots only (bench players are not in `lineup`).
  const { candidates, candidateById } = useMemo(() => {
    const list: OnPitchCandidate[] = [];
    const byId = new Map<number, OnPitchCandidate>();
    for (const [slot, playerId] of Object.entries(lineup) as [
      PitchSlot,
      number | null | undefined,
    ][]) {
      if (slot === "GK" || !playerId) continue;
      const player = playersById.get(playerId);
      if (!player || player.isGoalkeeper) continue;
      const skills = readSetPieceSkills(player);
      const entry: OnPitchCandidate = {
        player,
        slot,
        ...skills,
      };
      list.push(entry);
      byId.set(playerId, entry);
    }
    return { candidates: list, candidateById: byId };
  }, [lineup, playersById]);

  const bestFreeKick = useMemo(
    () => pickBestCandidate(candidates, "freeKick"),
    [candidates],
  );
  const bestPenalty = useMemo(
    () => pickBestCandidate(candidates, "penalty"),
    [candidates],
  );

  const manualFk =
    freeKickTakerId != null ? (candidateById.get(freeKickTakerId) ?? null) : null;
  const manualPen =
    penaltyTakerId != null ? (candidateById.get(penaltyTakerId) ?? null) : null;

  const activeFk = manualFk ?? bestFreeKick;
  const activePen = manualPen ?? bestPenalty;

  const handleDrop = (role: "freeKick" | "penalty", droppedPlayerId: number) => {
    if (disabled) return;
    if (!candidateById.has(droppedPlayerId)) {
      onInvalidDrop?.(t("onlyOnPitchOutfield"));
      return;
    }
    onAssign(role, droppedPlayerId);
  };

  return (
    <GlassPanel size="md" className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-8 -top-8 w-24 h-24 rounded-full bg-primary/5 blur-2xl"
      />
      <div className="relative">
        <div className="flex items-center gap-2 mb-3">
          <span className="flex items-center justify-center w-8 h-8 rounded-lg bg-primary/15 text-primary border border-primary/20 shrink-0">
            <AppIcon name="sports_soccer" className="text-base" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-black uppercase tracking-[0.08em] text-on-surface truncate">
              {t("title")}
            </div>
            <div className="text-kicker font-bold uppercase tracking-widest text-outline truncate">
              {t("subtitle")}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <TakerDropSlot
            role="freeKick"
            title={t("freeKick")}
            roleCaption={t("freeKickRole")}
            icon="flag"
            candidate={activeFk}
            isManual={manualFk !== null}
            skillLabel={
              activeFk
                ? t("skillFk", { value: Math.floor(activeFk.freeKicks) })
                : null
            }
            badgeLabel={manualFk ? t("manualTag") : t("autoTag")}
            emptyLabel={t("emptyLineup")}
            resetAriaLabel={t("resetAria")}
            disabled={disabled}
            onDropPlayer={(pid) => handleDrop("freeKick", pid)}
            onReset={() => onAssign("freeKick", null)}
          />
          <TakerDropSlot
            role="penalty"
            title={t("penalty")}
            roleCaption={t("penaltyRole")}
            icon="sports_soccer"
            candidate={activePen}
            isManual={manualPen !== null}
            skillLabel={
              activePen
                ? t("skillPen", { value: Math.floor(activePen.penalties) })
                : null
            }
            badgeLabel={manualPen ? t("manualTag") : t("autoTag")}
            emptyLabel={t("emptyLineup")}
            resetAriaLabel={t("resetAria")}
            disabled={disabled}
            onDropPlayer={(pid) => handleDrop("penalty", pid)}
            onReset={() => onAssign("penalty", null)}
          />
        </div>

        <p className="mt-2.5 font-body text-kicker leading-relaxed text-outline">
          {t("autoFallbackHint")}
        </p>
      </div>
    </GlassPanel>
  );
}

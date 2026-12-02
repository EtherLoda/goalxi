"use client";

import React, { useState, useCallback } from "react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import type { Player } from "@/lib/api";
import type {
  DefensiveLineValue,
  LineupMap,
  PitchSlot,
  PitchWidthValue,
  PositionKey,
} from "../types";
import { PITCH_SLOTS } from "../types";
import { computeDimensionOffsets, PITCH_COORDS } from "./pitch-grid";
import { PositionSlot } from "./PositionSlot";
import { DURATION, EASE } from "@/lib/motion";

/**
 * Nearest slot in a cardinal direction, used by the keyboard navigation.
 * Weighting the sideways offset above the forward one means a diagonal
 * neighbour loses to a straight one, which is what "press right to go right"
 * has to feel like.
 */
function neighbourSlot(
  from: PitchSlot,
  direction: "up" | "down" | "left" | "right",
): PitchSlot | null {
  const origin = PITCH_COORDS[from];
  let best: PitchSlot | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const candidate of PITCH_SLOTS) {
    if (candidate === from) continue;
    const point = PITCH_COORDS[candidate];
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    const forward =
      direction === "up"
        ? -dy
        : direction === "down"
          ? dy
          : direction === "left"
            ? -dx
            : dx;
    if (forward <= 2) continue;
    const sideways =
      direction === "up" || direction === "down" ? Math.abs(dx) : Math.abs(dy);
    const score = forward + sideways * 1.6;
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

/**
 * Where the defensive-line band sits on the 0-100 pitch, in the same
 * orientation as the slots (attacking goal at the top, own goal at the
 * bottom). These track the translateY values in `pitch-grid.ts`: a low line
 * holds deeper, a high line pushes up.
 */
const DEFENSIVE_LINE_BAND_Y: Record<DefensiveLineValue, number> = {
  low: 62,
  mid: 50,
  high: 38,
};

interface PitchFieldProps {
  lineup: LineupMap;
  playersById: Map<number, Player>;
  /** Unassigned players, offered when an empty slot is activated by keyboard. */
  availablePlayers: Player[];
  defensiveLine: DefensiveLineValue;
  pitchWidth: PitchWidthValue;
  isDragging: boolean;
  onDrop: (
    toSlot: PitchSlot,
    playerId: number,
    fromSlot: PositionKey | null,
  ) => void;
  onRemove: (slot: PitchSlot) => void;
  onDragStart: (slot: PitchSlot) => void;
  onDragEnd: () => void;
  /**
   * Two-way selection with the roster rail: clicking a marker selects that
   * player (the rail scrolls to the card), and clicking a card rings the
   * marker here. The id lives in the parent so both ends read the same value.
   */
  selectedPlayerId?: number | null;
  onSelectPlayer?: (playerId: number) => void;
}

const DRAG_MIME = "application/x-goalxi-player";

/**
 * SVG-based 2D pitch. Renders the 24 pitch slots and reacts to dimension changes
 * by translating the lines up/down (defensiveLine) and scaling X (pitchWidth).
 */
export function PitchField({
  lineup,
  playersById,
  availablePlayers,
  defensiveLine,
  pitchWidth,
  isDragging,
  onDrop,
  onRemove,
  onDragStart,
  onDragEnd,
  selectedPlayerId = null,
  onSelectPlayer,
}: PitchFieldProps) {
  const t = useTranslations("tactics.pitch");
  const [dragOverSlot, setDragOverSlot] = useState<PitchSlot | null>(null);
  const [draggingFromSlot, setDraggingFromSlot] = useState<PitchSlot | null>(
    null,
  );
  // Keyboard model, mirroring drag-and-drop without a pointer:
  //   Enter on a filled slot  -> pick it up
  //   arrows                  -> move focus to the neighbouring slot
  //   Enter on any slot       -> drop there (swap if it is occupied)
  //   Enter on an empty slot  -> open a native <select> of unassigned players
  //   Esc                     -> cancel the pick-up
  // Arrow-key navigation needs focus to actually move, so `focusSlot` reaches
  // for the slot's own focusable element (the marker, or the empty wrapper).
  const [pickedSlot, setPickedSlot] = useState<PitchSlot | null>(null);
  const [pickerSlot, setPickerSlot] = useState<PitchSlot | null>(null);

  const focusSlot = useCallback((slot: PitchSlot) => {
    const el = document.querySelector<HTMLElement>(
      `[data-slot="${slot}"] [tabindex], [data-slot="${slot}"][tabindex]`,
    );
    el?.focus();
  }, []);

  const handleSlotKeyDown = useCallback(
    (slot: PitchSlot) => (event: React.KeyboardEvent) => {
      const direction =
        event.key === "ArrowUp"
          ? "up"
          : event.key === "ArrowDown"
            ? "down"
            : event.key === "ArrowLeft"
              ? "left"
              : event.key === "ArrowRight"
                ? "right"
                : null;
      if (direction) {
        const next = neighbourSlot(slot, direction);
        if (next) {
          event.preventDefault();
          focusSlot(next);
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setPickedSlot(null);
        setPickerSlot(null);
        return;
      }
      if (event.key !== "Enter" && event.key !== " ") return;
      // The marker's remove button is a real button; let it activate itself.
      if ((event.target as HTMLElement).tagName === "BUTTON") return;
      event.preventDefault();
      const occupant = lineup[slot];
      if (pickedSlot) {
        if (pickedSlot !== slot) {
          onDrop(slot, lineup[pickedSlot]!, pickedSlot);
        }
        setPickedSlot(null);
        return;
      }
      if (occupant !== undefined) {
        setPickedSlot(slot);
        return;
      }
      setPickerSlot(slot);
    },
    [focusSlot, lineup, onDrop, pickedSlot],
  );

  const offsets = computeDimensionOffsets(defensiveLine, pitchWidth);
  // Slots spread apart when pitch is wide, but each card should keep a
  // fixed visual width — so children counter-scale against the parent scaleX.
  const counterScaleX = 1 / offsets.scaleX;

  const handleSlotDrop = useCallback(
    (slot: PitchSlot) => (playerId: number) => {
      const fromSlot = draggingFromSlot;
      setDragOverSlot(null);
      setDraggingFromSlot(null);
      onDrop(slot, playerId, fromSlot);
    },
    [draggingFromSlot, onDrop],
  );

  return (
    <div
      className={`relative w-full aspect-[3/4] rounded-2xl overflow-hidden border border-white/[0.08] bg-ink-750 shadow-[inset_0_0_60px_rgba(0,0,0,0.35)] transition-shadow duration-deliberate`}
    >
      {/* Pitch surface */}
      <div className="absolute inset-0 bg-gradient-to-b from-pitch-deep/50 via-pitch-mid/35 to-pitch-dark/55" />
      {/* Mowing stripes: 10 equal alternating bands (5 per half), meeting cleanly on the halfway line. */}
      <div className="absolute inset-0 opacity-[0.55] bg-[repeating-linear-gradient(180deg,rgba(255,255,255,0.028)_0%,rgba(255,255,255,0.028)_10%,rgba(0,0,0,0.10)_10%,rgba(0,0,0,0.10)_20%)]" />
      {/* Vignette — pulls the eye to the middle and hides the seam where the
          rounded corners meet the panel behind. */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(0,0,0,0.35)_100%)]" />

      {/* SVG pitch markings — V06: lines were 0.18 alpha, which disappeared
          behind a card at 0.9 opacity. 0.30 keeps them readable. The user
          space is 75 × 100, not 100 × 100: with `preserveAspectRatio="none"`
          the drawing is stretched to the container (`aspect-[3/4]`), so a
          square box scaled x by 3/4 of y and every circle became a vertical
          oval. Matching the box to the container keeps both scales equal, so
          the spots, the D and the circle stay round. */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        viewBox="0 0 75 100"
        preserveAspectRatio="none"
      >
        {/* Outer line */}
        <rect
          x="1.5"
          y="2"
          width="72"
          height="96"
          fill="none"
          stroke="rgba(0,228,121,0.3)"
          strokeWidth="0.4"
        />
        {/* Center line, center circle, and center spot — anchored dead-center at (37.5, 50) */}
        <line
          x1="1.5"
          y1="50"
          x2="73.5"
          y2="50"
          stroke="rgba(0,228,121,0.3)"
          strokeWidth="0.4"
        />
        <circle
          cx="37.5"
          cy="50"
          r="9"
          fill="none"
          stroke="rgba(0,228,121,0.3)"
          strokeWidth="0.4"
        />
        <circle cx="37.5" cy="50" r="0.6" fill="rgba(0,228,121,0.4)" />
        {/* Penalty areas (attacking = top) */}
        <path
          d="M 15 2 L 15 16 L 60 16 L 60 2"
          fill="none"
          stroke="rgba(0,228,121,0.3)"
          strokeWidth="0.4"
        />
        <path
          d="M 15 98 L 15 84 L 60 84 L 60 98"
          fill="none"
          stroke="rgba(0,228,121,0.3)"
          strokeWidth="0.4"
        />
        {/* Goal areas */}
        <path
          d="M 24 2 L 24 8 L 51 8 L 51 2"
          fill="none"
          stroke="rgba(0,228,121,0.2)"
          strokeWidth="0.3"
        />
        <path
          d="M 24 98 L 24 92 L 51 92 L 51 98"
          fill="none"
          stroke="rgba(0,228,121,0.2)"
          strokeWidth="0.3"
        />
        {/* Penalty spots and the D — the marks that make it read as a pitch
            rather than a green rectangle. Radii are true circles in user
            units, which is only possible because the box is 3:4 like the
            container (see the viewBox note above). */}
        <circle cx="37.5" cy="12" r="0.6" fill="rgba(0,228,121,0.3)" />
        <circle cx="37.5" cy="88" r="0.6" fill="rgba(0,228,121,0.3)" />
        <path
          d="M 29.5 16 A 9 9 0 0 0 45.5 16"
          fill="none"
          stroke="rgba(0,228,121,0.22)"
          strokeWidth="0.35"
        />
        <path
          d="M 29.5 84 A 9 9 0 0 1 45.5 84"
          fill="none"
          stroke="rgba(0,228,121,0.22)"
          strokeWidth="0.35"
        />
        {/* Corner arcs */}
        <path
          d="M 1.5 6 A 4 4 0 0 0 5.5 2"
          fill="none"
          stroke="rgba(0,228,121,0.25)"
          strokeWidth="0.35"
        />
        <path
          d="M 73.5 6 A 4 4 0 0 1 69.5 2"
          fill="none"
          stroke="rgba(0,228,121,0.25)"
          strokeWidth="0.35"
        />
        <path
          d="M 1.5 94 A 4 4 0 0 1 5.5 98"
          fill="none"
          stroke="rgba(0,228,121,0.25)"
          strokeWidth="0.35"
        />
        <path
          d="M 73.5 94 A 4 4 0 0 0 69.5 98"
          fill="none"
          stroke="rgba(0,228,121,0.25)"
          strokeWidth="0.35"
        />
      </svg>

      {/* Defensive line indicator band — centered symmetrically around its target Y
          (so mid=50 spans 47.5..52.5, centered squarely on the halfway line). */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        viewBox="0 0 75 100"
        preserveAspectRatio="none"
      >
        <motion.rect
          x="10.5"
          width="54"
          height="5"
          rx="2.5"
          fill="rgba(0,228,121,0.10)"
          initial={false}
          animate={{ y: DEFENSIVE_LINE_BAND_Y[defensiveLine] - 2.5 }}
          transition={{ duration: DURATION.slow, ease: EASE.standard }}
        />
      </svg>

      {/* Position slots — apply defensiveLine translation & pitchWidth scaling */}
      <div
        className="absolute inset-0 transition-transform duration-slow ease-standard"
        style={{
          transform: `translateY(${offsets.translateY}%) scaleX(${offsets.scaleX})`,
          transformOrigin: "center center",
        }}
      >
        {PITCH_SLOTS.map((slot) => {
          const playerId = lineup[slot] ?? null;
          const player = playerId ? (playersById.get(playerId) ?? null) : null;
          return (
            <div
              key={slot}
              onKeyDown={handleSlotKeyDown(slot)}
              onDragEnter={() => setDragOverSlot(slot)}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverSlot(null);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const droppedId = e.dataTransfer.getData(DRAG_MIME);
                if (droppedId) handleSlotDrop(slot)(Number(droppedId));
              }}
            >
              <PositionSlot
                slot={slot}
                playerId={playerId}
                player={player}
                isGkSlot={slot === "GK"}
                isDragOver={dragOverSlot === slot}
                isDropTarget={dragOverSlot === slot}
                isDragging={isDragging}
                counterScaleX={counterScaleX}
                isSelected={playerId !== null && playerId === selectedPlayerId}
                onSelect={
                  playerId !== null && onSelectPlayer
                    ? () => onSelectPlayer(playerId)
                    : undefined
                }
                onDrop={handleSlotDrop(slot)}
                onRemove={() => onRemove(slot)}
                onDragStart={() => {
                  setDraggingFromSlot(slot);
                  onDragStart(slot);
                }}
                onDragEnd={() => {
                  setDraggingFromSlot(null);
                  setDragOverSlot(null);
                  onDragEnd();
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Keyboard placement. A pointer user drags a card; a keyboard user
          presses Enter on an empty slot and gets a native <select>, which is
          focusable, screen-reader labelled and dismissible with Esc without any
          custom listbox code. */}
      {pickerSlot && (
        <div
          className="absolute inset-0 z-30 flex items-center justify-center bg-black/50 backdrop-blur-sm"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setPickerSlot(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("assignTitle", { slot: pickerSlot })}
            className="glass-panel rounded-xl p-4 w-[260px] flex flex-col gap-3"
          >
            <p className="font-label text-kicker tracking-widest uppercase text-outline">
              {t("assignTitle", { slot: pickerSlot })}
            </p>
            <select
              autoFocus
              defaultValue=""
              aria-label={t("assignTitle", { slot: pickerSlot })}
              onChange={(e) => {
                if (!e.target.value) return;
                onDrop(pickerSlot, Number(e.target.value), null);
                setPickerSlot(null);
              }}
              className="w-full rounded-lg bg-surface-container-low border border-outline-variant/40 px-3 py-2 text-sm text-on-surface"
            >
              <option value="" disabled>
                {t("assignPlaceholder")}
              </option>
              {availablePlayers.map((player) => (
                <option key={player.id} value={player.id}>
                  {player.name} · {player.position}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setPickerSlot(null)}
              className="self-end rounded-lg px-3 py-1.5 font-label text-kicker tracking-widest uppercase text-on-surface-variant hover:text-on-surface transition-colors duration-quick"
            >
              {t("cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

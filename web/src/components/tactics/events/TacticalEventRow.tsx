"use client";

/**
 * TacticalEventRow — one numbered tactical-change card.
 *
 * Layout follows the match-engine planner the manager already knows:
 *
 *   ┌───────────────────────────────────────────────┐
 *   │ (1) 瑞政 取代 书炜                        ▾ │
 *   │     第 73 分钟                                 │
 *   │  [ 出 ]   ⇄   [ 入 ]                          │
 *   │  −  ──────●──────  73'  +                     │
 *   │  [ 始终 ▾ ]            [ 车 ▾ ]               │
 *   │  高级条件                                    │
 *   └───────────────────────────────────────────────┘
 *
 * Both halves are drop targets: drag a starter off the pitch onto 出 and a
 * substitute off the bench onto 入 (the board is three steps away, so the drop
 * is the fast path; the selects inside `高级条件` remain the keyboard path).
 *
 * A move card has one player slot instead of two, and its second control is the
 * destination position rather than a second player.
 */
import { AppIcon } from "@/components/icons/AppIcon";
import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import type { Player } from "@/lib/api";
import { positionShortLabel } from "../shared/position-legend";
import {
  DEFENSIVE_LINE_VALUES,
  EVENT_CONDITIONS,
  PITCH_SLOTS,
  PITCH_WIDTH_VALUES,
  type DefensiveLineValue,
  type EventCondition,
  type PitchWidthValue,
  type PositionKey,
  type TacticalEvent,
} from "../types";
import { EventPlayerSlot } from "./EventPlayerSlot";
import { PLAYER_DRAG_MIME } from "../shared/usePlayerDrag";

interface TacticalEventRowProps {
  index: number;
  event: TacticalEvent;
  starters: Player[];
  bench: Player[];
  pitchPlayers: Player[];
  disabled: boolean;
  /** Upper bound for the minute slider (90 for regular matches, 120 for knockout matches). */
  maxMinute?: number;
  onUpdate: (index: number, patch: Partial<TacticalEvent>) => void;
  onRemove: (index: number) => void;
}

// 0 is "no minute chosen yet": a fresh card starts there, and the validator
// refuses to submit a change that never got a real minute (the API accepts
// 1..120 for substitutions, moves and tactical changes).
const MIN_MINUTE = 0;
const DEFAULT_MAX_MINUTE = 90;

export function TacticalEventRow({
  index,
  event,
  starters,
  bench,
  pitchPlayers,
  disabled,
  maxMinute = DEFAULT_MAX_MINUTE,
  onUpdate,
  onRemove,
}: TacticalEventRowProps) {
  const effectiveMaxMinute = Math.max(maxMinute, event.minute);
  const t = useTranslations("tactics.events");
  const tCond = useTranslations("tactics.events.condition");
  const tDim = useTranslations("tactics.dimensions");
  const isSub = event.kind === "sub";
  const isMove = event.kind === "move";
  const isTactic = event.kind === "tactic";

  const [open, setOpen] = useState(true);
  const [advanced, setAdvanced] = useState(false);

  /** Every squad member, so a slot can render its player without a lookup prop. */
  const playersById = useMemo(() => {
    const map = new Map<number, Player>();
    for (const player of [...starters, ...bench, ...pitchPlayers])
      map.set(player.id, player);
    return map;
  }, [starters, bench, pitchPlayers]);

  const outPlayer = isSub ? (playersById.get(event.outId) ?? null) : null;
  const inPlayer = isSub ? (playersById.get(event.inId) ?? null) : null;
  const mover = isMove ? (playersById.get(event.playerId) ?? null) : null;

  const starterIds = useMemo(
    () => new Set(starters.map((p) => p.id)),
    [starters],
  );
  const benchIds = useMemo(() => new Set(bench.map((p) => p.id)), [bench]);
  const pitchIds = useMemo(
    () => new Set(pitchPlayers.map((p) => p.id)),
    [pitchPlayers],
  );

  const title = isSub
    ? inPlayer && outPlayer
      ? t("summarySub", { in: inPlayer.name, out: outPlayer.name })
      : t("untitledSub")
    : isMove
      ? mover
        ? t("summaryMove", { player: mover.name, position: event.toSlot })
        : t("untitledMove")
      : (() => {
          const parts: string[] = [];
          if (event.defensiveLine) {
            parts.push(
              t("summaryTacticLine", {
                line: tDim(`defensiveLine.${event.defensiveLine}`),
              }),
            );
          }
          if (event.pitchWidth) {
            parts.push(
              t("summaryTacticWidth", {
                width: tDim(`pitchWidth.${event.pitchWidth}`),
              }),
            );
          }
          return parts.length > 0 ? parts.join(" · ") : t("untitledTactic");
        })();

  const setMinute = (next: number) => {
    const clamped = Math.max(MIN_MINUTE, Math.min(effectiveMaxMinute, next));
    if (clamped !== event.minute)
      onUpdate(index, { minute: clamped } as Partial<TacticalEvent>);
  };

  const setCondition = (condition: EventCondition) =>
    onUpdate(index, {
      condition,
      // `always` is the implicit default — strip the field so the payload stays
      // clean rather than sending a value the engine reads as "no condition".
      ...(condition === "always" ? { condition: undefined } : {}),
    } as Partial<TacticalEvent>);

  const dropHandlers = isSub
    ? {
        out: (playerId: number) => {
          if (!starterIds.has(playerId) || playerId === event.inId) return;
          onUpdate(index, { outId: playerId } as Partial<TacticalEvent>);
        },
        in: (playerId: number) => {
          if (!benchIds.has(playerId) || playerId === event.outId) return;
          onUpdate(index, { inId: playerId } as Partial<TacticalEvent>);
        },
      }
    : isMove
      ? {
          player: (playerId: number) => {
            if (!pitchIds.has(playerId)) return;
            onUpdate(index, { playerId } as Partial<TacticalEvent>);
          },
        }
      : null;

  /** Track a drag from anywhere in the editor, so empty slots light up. */
  const [dragging, setDragging] = useState(false);
  const onCardDragOver = (e: React.DragEvent) => {
    if (!isTactic && e.dataTransfer.types.includes(PLAYER_DRAG_MIME)) {
      setDragging(true);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, marginTop: 0, overflow: "hidden" }}
      transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
      onDragOver={onCardDragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={() => setDragging(false)}
      className={`relative overflow-hidden rounded-xl border bg-surface-container/40 transition-colors ${
        dragging ? "border-primary/50" : "border-outline-variant/20"
      }`}
      data-testid={`tactical-event-${index}`}
    >
      {/* ----------------------------------------------------------- header */}
      <div className="flex items-start gap-2 px-3 py-2.5">
        <span
          aria-hidden
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 font-label text-label font-bold tabular-nums text-primary"
        >
          {index + 1}
        </span>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 rounded-md"
        >
          <span className="block truncate font-body text-sm font-semibold text-on-surface">
            {title}
          </span>
          <span className="mt-0.5 flex items-center gap-1 font-body text-kicker text-on-surface-variant/70">
            <AppIcon name="schedule" className="text-[11px]" />
            {event.minute >= 1
              ? t("atMinute", { minute: event.minute })
              : t("minuteUnset")}
          </span>
        </button>
        <span
          className={`mt-0.5 hidden shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 font-label text-kicker font-bold uppercase tracking-widest sm:inline-flex ${
            isSub
              ? "border-primary/30 bg-primary/10 text-primary"
              : isMove
                ? "border-tertiary/30 bg-tertiary/10 text-tertiary"
                : "border-secondary/30 bg-secondary/10 text-secondary"
          }`}
        >
          <AppIcon
            name={isSub ? "swap_horiz" : isMove ? "open_with" : "tune"}
            className="text-kicker"
          />
          {isSub ? t("sub") : isMove ? t("move") : t("tactic")}
        </span>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-label={open ? t("collapseAria") : t("expandAria")}
          className="mt-0.5 shrink-0 rounded p-1 text-outline transition hover:bg-white/5 hover:text-on-surface"
        >
          <motion.span
            aria-hidden
            animate={{ rotate: open ? 0 : -90 }}
            className="flex"
          >
            <AppIcon name="expand_more" className="text-[16px]" />
          </motion.span>
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-3 border-t border-outline-variant/15 px-3 py-3">
              {/* ------------------------------------------------ player slots / tactic controls */}
              {isSub ? (
                <div className="flex items-stretch gap-2">
                  <div className="min-w-0 flex-1">
                    <EventPlayerSlot
                      label={t("outLabel")}
                      player={outPlayer}
                      placeholder={t("dropOut")}
                      tone="out"
                      disabled={disabled}
                      onDropPlayer={dropHandlers!.out!}
                      onClear={() =>
                        onUpdate(index, { outId: 0 } as Partial<TacticalEvent>)
                      }
                      clearAriaLabel={t("clearPlayerAria")}
                      testId={`event-${index}-out`}
                    />
                  </div>
                  <span
                    aria-hidden
                    className="flex shrink-0 items-center text-outline"
                  >
                    <AppIcon name="swap_horiz" className="text-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <EventPlayerSlot
                      label={t("inLabel")}
                      player={inPlayer}
                      placeholder={t("dropIn")}
                      tone="in"
                      disabled={disabled}
                      onDropPlayer={dropHandlers!.in!}
                      onClear={() =>
                        onUpdate(index, { inId: 0 } as Partial<TacticalEvent>)
                      }
                      clearAriaLabel={t("clearPlayerAria")}
                      testId={`event-${index}-in`}
                    />
                  </div>
                </div>
              ) : isMove ? (
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <EventPlayerSlot
                      label={event.toSlot}
                      player={mover}
                      placeholder={t("dropPlayer")}
                      tone="in"
                      disabled={disabled}
                      onDropPlayer={dropHandlers!.player!}
                      onClear={() =>
                        onUpdate(index, {
                          playerId: 0,
                        } as Partial<TacticalEvent>)
                      }
                      clearAriaLabel={t("clearPlayerAria")}
                      testId={`event-${index}-player`}
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-kicker uppercase tracking-widest text-outline">
                      {tDim("defensiveLine.label")}
                    </span>
                    <select
                      value={event.defensiveLine ?? ""}
                      onChange={(e) =>
                        onUpdate(index, {
                          defensiveLine: e.target.value
                            ? (e.target.value as DefensiveLineValue)
                            : undefined,
                        } as Partial<TacticalEvent>)
                      }
                      disabled={disabled}
                      data-testid={`event-${index}-defensive-line`}
                      className="w-full rounded-lg border border-white/10 bg-surface-container px-2 py-1.5 font-body text-label text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      <option value="">{t("keepUnchanged")}</option>
                      {DEFENSIVE_LINE_VALUES.map((val) => (
                        <option key={val} value={val}>
                          {tDim(`defensiveLine.${val}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-kicker uppercase tracking-widest text-outline">
                      {tDim("pitchWidth.label")}
                    </span>
                    <select
                      value={event.pitchWidth ?? ""}
                      onChange={(e) =>
                        onUpdate(index, {
                          pitchWidth: e.target.value
                            ? (e.target.value as PitchWidthValue)
                            : undefined,
                        } as Partial<TacticalEvent>)
                      }
                      disabled={disabled}
                      data-testid={`event-${index}-pitch-width`}
                      className="w-full rounded-lg border border-white/10 bg-surface-container px-2 py-1.5 font-body text-label text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      <option value="">{t("keepUnchanged")}</option>
                      {PITCH_WIDTH_VALUES.map((val) => (
                        <option key={val} value={val}>
                          {tDim(`pitchWidth.${val}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {/* ------------------------------------------------------ minute */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMinute(event.minute - 1)}
                  disabled={disabled || event.minute <= MIN_MINUTE}
                  aria-label={t("decreaseMinute")}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/10 font-bold text-on-surface-variant transition hover:border-primary/40 hover:text-primary disabled:opacity-40"
                >
                  −
                </button>
                <input
                  type="range"
                  min={MIN_MINUTE}
                  max={effectiveMaxMinute}
                  step={1}
                  value={event.minute}
                  onChange={(e) => setMinute(Number(e.target.value))}
                  disabled={disabled}
                  aria-label={t("minute")}
                  className="h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-outline-variant/40 accent-primary disabled:cursor-not-allowed"
                />
                <span
                  className={`w-12 shrink-0 text-right font-mono text-label font-bold tabular-nums ${
                    event.minute >= 1 ? "text-on-surface" : "text-outline"
                  }`}
                >
                  {event.minute >= 1 ? `${event.minute}'` : t("minuteUnset")}
                </span>
                <button
                  type="button"
                  onClick={() => setMinute(event.minute + 1)}
                  disabled={disabled || event.minute >= effectiveMaxMinute}
                  aria-label={t("increaseMinute")}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/10 font-bold text-on-surface-variant transition hover:border-primary/40 hover:text-primary disabled:opacity-40"
                >
                  +
                </button>
              </div>

              {/* --------------------------------------------------- dropdowns */}
              {/* The 2-up grid mirrors the planner the players know: on a move
                  the left select picks the destination position, on a sub the
                  replacement inherits the outgoing player's role, so only the
                  condition is left to choose and that select spans the row. */}
              <div
                className={`grid gap-2 ${isMove ? "grid-cols-2" : "grid-cols-1"}`}
              >
                {isMove ? (
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-kicker uppercase tracking-widest text-outline">
                      {t("positionLabel")}
                    </span>
                    <select
                      value={event.toSlot}
                      onChange={(e) =>
                        onUpdate(index, {
                          toSlot: e.target.value as PositionKey,
                        } as Partial<TacticalEvent>)
                      }
                      disabled={disabled}
                      className="w-full rounded-lg border border-white/10 bg-surface-container px-2 py-1.5 font-body text-label text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      {PITCH_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {positionShortLabel(slot)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="flex flex-col gap-1">
                  <span className="font-label text-kicker uppercase tracking-widest text-outline">
                    {t("conditionLabel")}
                  </span>
                  <select
                    value={event.condition ?? "always"}
                    onChange={(e) =>
                      setCondition(e.target.value as EventCondition)
                    }
                    disabled={disabled}
                    className="w-full rounded-lg border border-white/10 bg-surface-container px-2 py-1.5 font-body text-label text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                  >
                    {EVENT_CONDITIONS.map((condition) => (
                      <option key={condition} value={condition}>
                        {tCond(condition)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* ------------------------------------------------ advanced row */}
              <div className="flex items-center justify-between border-t border-outline-variant/15 pt-2">
                <button
                  type="button"
                  onClick={() => setAdvanced((prev) => !prev)}
                  aria-expanded={advanced}
                  className="flex items-center gap-1 font-label text-kicker font-bold uppercase tracking-widest text-outline transition hover:text-on-surface"
                >
                  {t("advanced")}
                  <AppIcon
                    name={advanced ? "expand_less" : "expand_more"}
                    className="text-[14px]"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(index)}
                  disabled={disabled}
                  aria-label={t("deleteAria")}
                  className="rounded p-1 text-outline transition hover:bg-error/10 hover:text-error disabled:opacity-50"
                >
                  <AppIcon name="delete" className="text-[15px]" />
                </button>
              </div>
              {advanced ? (
                <p className="rounded-lg bg-surface-container/40 px-2 py-1.5 font-body text-kicker leading-relaxed text-on-surface-variant/70">
                  {isSub
                    ? t("advancedSubHint")
                    : isMove
                      ? t("advancedMoveHint")
                      : t("advancedTacticHint")}
                </p>
              ) : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}

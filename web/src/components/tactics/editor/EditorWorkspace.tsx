"use client";

import React, { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { motion } from "motion/react";
import type { Player } from "@/lib/api";
import { PlayerRoster, type RosterDensity } from "../roster/PlayerRoster";
import { LaneStrengthPreview } from "../pitch/LaneStrengthPreview";
import { PitchField } from "../pitch/PitchField";
import { BenchStrip } from "../bench/BenchStrip";
import { DimensionsPanel } from "../dimensions/DimensionsPanel";
import { SetPieceTakersPanel } from "../events/SetPieceTakersPanel";
import { TacticalEventsPanel } from "../events/TacticalEventsPanel";
import { TeamTacticPicker } from "../team-tactic/TeamTacticPicker";
import { AppIcon } from "@/components/icons/AppIcon";
import { GlassPanel } from "@/components/ui/GlassPanel";
import { KickerLabel } from "@/components/ui/KickerLabel";
import type {
  BenchSlot,
  DefensiveLineValue,
  LineupMap,
  MatchAttitudeValue,
  PitchSlot,
  PitchWidthValue,
  PositionKey,
  TacticalEvent,
  TeamTacticCodeValue,
} from "../types";
import { EDITOR_TABS, type EditorTab } from "./use-url-tab";
import type { EditorViewport } from "./use-editor-viewport";
import { DURATION, EASE } from "@/lib/motion";

interface EditorWorkspaceProps {
  view: EditorViewport;
  tab: EditorTab;
  // Pitch
  lineup: LineupMap;
  bench: Partial<Record<BenchSlot, number | null>>;
  playersById: Map<number, Player>;
  players: Player[];
  assignedPlayerIds: Set<number>;
  // Dimensions
  pitchWidth: PitchWidthValue;
  defensiveLine: DefensiveLineValue;
  matchAttitude: MatchAttitudeValue;
  moraleLevel?: number;
  attitudeRestricted: boolean;
  onMatchAttitudeChange: (attitude: MatchAttitudeValue) => void;
  // Team tactic
  teamTactic: TeamTacticCodeValue | null;
  onTeamTacticChange: (tactic: TeamTacticCodeValue | null) => void;
  // Set-piece takers
  freeKickTakerId: number | null;
  penaltyTakerId: number | null;
  onSetPieceTakerChange: (
    role: "freeKick" | "penalty",
    playerId: number | null,
  ) => void;
  onInvalidSetPieceDrop?: (reason: string) => void;
  // Events
  events: TacticalEvent[];
  maxEventMinute?: number;
  starters: Player[];
  benchPlayers: Player[];
  pitchPlayers: Player[];
  // Roster density (compact | detailed)
  density: RosterDensity;
  onDensityChange: (density: RosterDensity) => void;
  // State
  isDragging: boolean;
  isLocked: boolean;
  isYouth?: boolean;
  // Handlers
  onPitchDrop: (
    toSlot: PitchSlot,
    playerId: number,
    fromSlot: PositionKey | null,
  ) => void;
  onBenchDrop: (
    toSlot: BenchSlot,
    playerId: number,
    fromSlot: PositionKey | null,
  ) => void;
  onRemovePitch: (slot: PitchSlot) => void;
  onRemoveBench: (slot: BenchSlot) => void;
  onDimensionChange: (
    key: "pitchWidth" | "defensiveLine",
    value: string,
  ) => void;
  onAddSub: () => void;
  onAddMove: () => void;
  onAddTacticChange: () => void;
  onUpdateEvent: (index: number, patch: Partial<TacticalEvent>) => void;
  onRemoveEvent: (index: number) => void;
  onDragStart: (slot: PositionKey) => void;
  onDragEnd: () => void;
  onRosterDragStart: (playerId: number) => void;
  /** 加载 rail — owned by `TacticsEditor` (recent lineups + presets). */
  loadPanel: React.ReactNode;
  /** 检阅 rail footer — the validation checklist, owned by `TacticsEditor`. */
  reviewPanel: React.ReactNode;
}

/**
 * The editor workspace — one pitch, four right rails.
 *
 * Every step keeps the pitch and the bench where they are and swaps only the
 * rail beside them:
 *
 *   加载 → recent lineups + presets     阵容 → the squad roster
 *   球队指示 → the change plan          检阅 → style + team tactic + checks
 *
 * That is a deliberate reversal of the earlier layout, where 加载 and 检阅
 * replaced the whole view and 球队指示 dropped the pitch. A manager who is
 * writing "at 60' bring on the winger" needs to see which winger is on the
 * pitch and which is on the bench; hiding the board to show the form made the
 * one screen that needs context the one screen without it. Keeping the board
 * mounted also means a drag that starts on the pitch can end on a change card
 * without the board unmounting mid-gesture.
 *
 * The roster is the only scroll container — it caps its own height and scrolls
 * once the cap is reached, so the panel hugs its content instead of stretching
 * to a viewport-tall rail — while the other rails simply flow. On mobile the
 * rail stacks above the board for every step except 阵容, where the board is
 * what the step is about.
 */
export function EditorWorkspace(props: EditorWorkspaceProps) {
  const {
    view,
    tab,
    lineup,
    bench,
    playersById,
    players,
    assignedPlayerIds,
    pitchWidth,
    defensiveLine,
    matchAttitude,
    moraleLevel = 5,
    attitudeRestricted,
    onMatchAttitudeChange,
    teamTactic,
    onTeamTacticChange,
    freeKickTakerId,
    penaltyTakerId,
    onSetPieceTakerChange,
    onInvalidSetPieceDrop,
    events,
    maxEventMinute,
    starters,
    benchPlayers,
    pitchPlayers,
    density,
    onDensityChange,
    isDragging,
    isLocked,
    isYouth = false,
    onPitchDrop,
    onBenchDrop,
    onRemovePitch,
    onRemoveBench,
    onDimensionChange,
    onAddSub,
    onAddMove,
    onAddTacticChange,
    onUpdateEvent,
    onRemoveEvent,
    onDragStart,
    onDragEnd,
    onRosterDragStart,
    loadPanel,
    reviewPanel,
  } = props;

  const t = useTranslations("tactics.teamTactic");

  // Keyboard placement needs the list of players still sitting on the bench
  // touchline — i.e. everyone not already on the pitch or the bench.
  const availablePlayers = players.filter((p) => !assignedPlayerIds.has(p.id));

  // Which pitch player the user last pointed at, from either end: clicking a
  // marker selects the roster row (which scrolls to it), clicking a row rings
  // the marker. Kept here because the pitch and the rail are siblings.
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);
  // Clicking the already-selected player clears the highlight.
  const handleSelectPlayer = (playerId: number) => {
    setSelectedPlayerId((prev) => (prev === playerId ? null : playerId));
  };

  const pitchColumn = (
    <div className="flex flex-col gap-gutter">
      {/* The pitch is `w-full aspect-[3/4]`, so its height is always ×4/3 of
          its width, and the cap that keeps the whole shape on screen belongs
          on the grid TRACK, not on this wrapper. Capping the wrapper left the
          `1fr` column still claiming the full remaining width and `mx-auto`
          turned that surplus into dead space on both sides of the pitch. */}
      <div className="w-full">
        <PitchField
          lineup={lineup}
          playersById={playersById}
          availablePlayers={availablePlayers}
          defensiveLine={defensiveLine}
          pitchWidth={pitchWidth}
          isDragging={isDragging}
          onDrop={onPitchDrop}
          onRemove={onRemovePitch}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          selectedPlayerId={selectedPlayerId}
          onSelectPlayer={handleSelectPlayer}
          isYouth={isYouth}
        />
      </div>
      <BenchStrip
        bench={bench}
        playersById={playersById}
        isDragging={isDragging}
        isYouth={isYouth}
        onDrop={onBenchDrop}
        onRemove={onRemoveBench}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      />
    </div>
  );

  const tacticPanel = (
    <div className="flex flex-col gap-gutter">
      <DimensionsPanel
        pitchWidth={pitchWidth}
        defensiveLine={defensiveLine}
        matchAttitude={matchAttitude}
        onChange={onDimensionChange}
        onMatchAttitudeChange={onMatchAttitudeChange}
        disabled={isLocked}
        attitudeRestricted={attitudeRestricted}
        hideAttitude={isYouth}
      />
      <GlassPanel size="md">
        <div className="mb-3 flex items-center gap-1.5">
          <AppIcon name="strategy" className="text-base text-primary" />
          <KickerLabel>{t("title")}</KickerLabel>
        </div>
        <TeamTacticPicker
          value={teamTactic}
          disabled={isLocked}
          onChange={onTeamTacticChange}
        />
      </GlassPanel>
    </div>
  );

  const instructionsPanel = (
    <div className="flex flex-col gap-gutter">
      <SetPieceTakersPanel
        lineup={lineup}
        playersById={playersById}
        freeKickTakerId={freeKickTakerId}
        penaltyTakerId={penaltyTakerId}
        disabled={isLocked}
        onAssign={onSetPieceTakerChange}
        onInvalidDrop={onInvalidSetPieceDrop}
      />
      <TacticalEventsPanel
        events={events}
        starters={starters}
        benchPlayers={benchPlayers}
        pitchPlayers={pitchPlayers}
        disabled={isLocked}
        maxMinute={maxEventMinute}
        onAddSub={onAddSub}
        onAddMove={onAddMove}
        onAddTacticChange={onAddTacticChange}
        onUpdate={onUpdateEvent}
        onRemove={onRemoveEvent}
        collapsible={false}
      />
    </div>
  );

  const effectiveAttitude: MatchAttitudeValue = attitudeRestricted
    ? "normal"
    : matchAttitude;
  const effectiveMoraleLevel = attitudeRestricted || isYouth ? 5 : moraleLevel;

  const lanePreview = !isYouth ? (
    <LaneStrengthPreview
      lineup={lineup}
      playersById={playersById}
      pitchWidth={pitchWidth}
      teamTactic={teamTactic}
      matchAttitude={effectiveAttitude}
      moraleLevel={effectiveMoraleLevel}
    />
  ) : null;

  const lineupRail = (
    <div className="flex flex-col gap-gutter lg:max-h-[calc(100vh-2rem)]">
      {lanePreview}
      <PlayerRoster
        players={players}
        assignedPlayerIds={assignedPlayerIds}
        density={density}
        onDensityChange={onDensityChange}
        isYouth={isYouth}
        selectedPlayerId={selectedPlayerId}
        onSelectPlayer={handleSelectPlayer}
        onDragStart={onRosterDragStart}
        onDragEnd={onDragEnd}
      />
    </div>
  );

  const reviewColumn = (
    <div className="flex flex-col gap-gutter">
      {lanePreview}
      {tacticPanel}
      {reviewPanel}
    </div>
  );

  const rightColumn =
    tab === "load"
      ? loadPanel
      : tab === "lineup"
        ? lineupRail
        : tab === "instructions"
          ? instructionsPanel
          : reviewColumn;

  // ------------------------------------------------------------- animation
  // Tab content fades; it does NOT slide horizontally on desktop, because the
  // panels scroll and a lateral move reads as a scroll jump. Mobile steps DO
  // slide, in the direction the user walked, because there is no shared
  // horizontal context to conflict with.
  const stepIndex = EDITOR_TABS.indexOf(tab);
  // Direction is state, not a ref: a ref read during render is what
  // `react-hooks/refs` exists to catch, and here the value genuinely takes part
  // in the render output (the sign of the x offset).
  const [previousStep, setPreviousStep] = useState<number | null>(null);
  const direction = previousStep === null || stepIndex >= previousStep ? 1 : -1;
  useEffect(() => {
    setPreviousStep(stepIndex);
  }, [stepIndex]);

  const board = (
    <div className="flex min-w-0 flex-col gap-gutter">{pitchColumn}</div>
  );

  const grid = (
    <div
      className="grid grid-cols-1 items-start justify-center gap-section lg:grid-cols-[minmax(0,1fr)_380px]"
      // The rail gets a fixed 380px — enough for the detailed roster card
      // (name row + ten skill bars) without wrapping — and every remaining
      // pixel goes to the pitch. The pitch keeps its 3:4 aspect, so a wider
      // column also means a taller one: it is allowed to run past the fold
      // rather than being capped back to a postage stamp.
      data-testid="editor-grid"
    >
      {board}
      {/* No fixed height here: `PlayerRoster` caps itself (`max-h`) so the
          panel ends just below its last name instead of stretching to a
          viewport-tall rail, and its inner list is the only scroll container.
          A definite ancestor height used to force that stretch. */}
      <div
        className={
          tab === "lineup" ? "lg:sticky lg:top-4" : "flex flex-col gap-gutter"
        }
        data-testid="editor-rail"
      >
        {rightColumn}
      </div>
    </div>
  );

  const content =
    view === "mobile" && tab !== "lineup" ? (
      <div className="flex flex-col gap-gutter">
        {rightColumn}
        {pitchColumn}
      </div>
    ) : (
      grid
    );

  // Moving focus into the new panel after a tab change is what makes the tab
  // bar usable by keyboard at all: without it, focus stays on the tab button
  // and the next Tab walks into the OTHER tab rather than the content the user
  // just opened. Skipped on first mount — stealing focus on page load would
  // scroll the page and is never what the user asked for.
  const panelRef = useRef<HTMLDivElement>(null);
  const hasMountedRef = useRef(false);
  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    if (view !== "desktop") return;
    const first = panelRef.current?.querySelector<HTMLElement>(
      'button:not([disabled]), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    first?.focus();
  }, [tab, view]);

  return (
    <motion.div
      ref={panelRef}
      key={`${view}-${tab}`}
      initial={
        view === "mobile"
          ? { opacity: 0, x: direction * 24 }
          : { opacity: 0, y: 8 }
      }
      animate={{ opacity: 1, x: 0, y: 0 }}
      transition={{
        duration: view === "mobile" ? DURATION.base : DURATION.quick,
        ease: view === "mobile" ? EASE.entrance : EASE.standard,
      }}
    >
      {content}
    </motion.div>
  );
}

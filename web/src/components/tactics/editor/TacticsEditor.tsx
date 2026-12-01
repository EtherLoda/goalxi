"use client";

import { AppIcon } from "@/components/icons/AppIcon";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { api, type Match, type Player, type Preset } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import {
  computeLockState,
  reducer,
  selectFormation,
  selectUnassignedPlayerIds,
  useTacticsState,
  type Action,
} from "../use-tactics-state";
import { hydratePreset, hydrateTactics } from "../api-helpers";
import {
  type ValidationContext,
  type ValidatorPlayer,
  validateLineup,
} from "../lineup-validator";
import {
  MAX_VOLUNTARY_SUBSTITUTIONS,
  type BenchMap,
  type BenchSlot,
  type EditorState,
  type LockState,
  type MatchAttitudeValue,
  type MatchStatus,
  type PitchSlot,
  type PositionKey,
  type TacticsDraft,
  type TeamTacticCodeValue,
  createEmptyDraft,
} from "../types";
import { EditorWorkspace } from "./EditorWorkspace";
import { EditorHeader } from "./EditorHeader";
import { EditorTabs } from "./EditorTabs";
import { EditorActionBar, EditorStepNav } from "./EditorStepper";
import { LoadStep } from "../load/LoadStep";
import { OverwritePresetDialog } from "../presets/OverwritePresetDialog";
import { ToastHost } from "../shared/ToastHost";
import { ReviewIssues } from "../review/ReviewIssues";
import { useRecentLineups } from "../load/use-recent-lineups";
import type { RecentLineup } from "../load/recent-lineups";
import { useEditorViewport } from "./use-editor-viewport";
import { useUrlTab } from "./use-url-tab";
import { useEditorDrag } from "../shared/usePlayerDrag";
import { useTeamTactics } from "../team-tactic/use-team-tactics";
import { checkTactic } from "../team-tactic/requirement";
import type { RosterDensity } from "../roster/PlayerRoster";

interface TacticsEditorProps {
  matchId: string;
  match: Match;
}

/**
 * Container component for the tactics editor. Wires up:
 *  - State (useReducer) with hydration, validation, countdown
 *  - API calls (submit, preset CRUD)
 *  - Drag-and-drop glue (pitch + bench slot drops)
 *  - The Bento grid of sections
 */
export function TacticsEditor({ matchId, match }: TacticsEditorProps) {
  const t = useTranslations("tactics");
  const locale = useLocale();
  const { team } = useAuth();
  const teamId = team?.id ?? "";

  // ---------------------------------------------------------------------
  // Server data
  // ---------------------------------------------------------------------
  const [presets, setPresets] = React.useState<Preset[]>([]);
  const [players, setPlayers] = React.useState<Player[]>([]);
  const [dataReady, setDataReady] = React.useState(false);
  const [dataError, setDataError] = React.useState<string | null>(null);
  // Roster density — personal view preference, not persisted (per project pattern).
  // Defaults to compact: the rail is a pick list, and one-line rows fit far more
  // players without scrolling; the detailed card stays one toggle away.
  const [density, setDensity] = React.useState<RosterDensity>("compact");

  // Initial lock state from match
  const matchStatus: MatchStatus = (match.status as MatchStatus) ?? "scheduled";
  const initialLock: LockState = useMemo(
    () => computeLockState(matchStatus, match.scheduledAt, Date.now()),
    [matchStatus, match.scheduledAt],
  );

  // ---------------------------------------------------------------------
  // Reducer
  // ---------------------------------------------------------------------
  const { state, dispatch, formation, isGkPlaced } = useTacticsState({
    initialLock,
  });
  const stateRef = useRef<EditorState>(state);
  stateRef.current = state;

  // ---------------------------------------------------------------------
  // Fetch initial data
  // ---------------------------------------------------------------------
  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    (async () => {
      try {
        const [tacticsRes, presetList, playerList] = await Promise.all([
          api.matches.getTactics(matchId),
          api.presets.list(teamId),
          api.players.getByTeam(teamId, true),
        ]);
        if (cancelled) return;
        setPresets(presetList);
        setPlayers(playerList.items);
        const myTactics =
          tacticsRes.homeTactics?.teamId === teamId
            ? tacticsRes.homeTactics
            : tacticsRes.awayTactics?.teamId === teamId
              ? tacticsRes.awayTactics
              : null;
        dispatch({ type: "HYDRATE", payload: hydrateTactics(myTactics) });
        setDataReady(true);
      } catch (err) {
        if (cancelled) return;
        setDataError(err instanceof Error ? err.message : "Failed to load");
        setDataReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [matchId, teamId, dispatch]);

  // ---------------------------------------------------------------------
  // Lock countdown
  // ---------------------------------------------------------------------
  useEffect(() => {
    if (state.lock.isLocked) return;
    const tick = () => {
      dispatch({
        type: "TICK_LOCK",
        now: Date.now(),
        scheduledAt: match.scheduledAt,
      });
    };
    tick();
    let interval: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (interval) return;
      interval = setInterval(tick, 1000);
    };
    const stop = () => {
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
    };
    const onVis = () => {
      if (document.visibilityState === "visible") start();
      else stop();
    };
    start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [state.lock.isLocked, match.scheduledAt, dispatch]);

  // ---------------------------------------------------------------------
  // PlayersById + validation context
  // ---------------------------------------------------------------------
  const playersById = useMemo(() => {
    const m = new Map<number, Player>();
    for (const p of players) m.set(p.id, p);
    return m;
  }, [players]);

  const validatorPlayersById = useMemo(() => {
    const m = new Map<number, ValidatorPlayer>();
    for (const p of players)
      m.set(p.id, { id: p.id, isGoalkeeper: p.isGoalkeeper, name: p.name });
    return m;
  }, [players]);

  const teamPlayerIds = useMemo(
    () => new Set(players.map((p) => p.id)),
    [players],
  );

  // The gate needs the requirement table, which is fetched async and cached
  // at module scope — calling the hook here as well as inside the workspace
  // resolves from that cache rather than issuing a second request.
  const teamTactics = useTeamTactics();
  const tacticGate = useMemo(() => {
    if (!state.draft.teamTactic) return null;
    if (!teamTactics.table) return null; // cannot check yet; do not invent a failure
    return checkTactic(
      state.draft.lineup,
      state.draft.teamTactic,
      teamTactics.table,
    );
  }, [state.draft.teamTactic, state.draft.lineup, teamTactics.table]);

  useEffect(() => {
    const ctx: ValidationContext = {
      draft: state.draft,
      teamPlayerIds,
      playersById: validatorPlayersById,
      tacticGate,
    };
    dispatch({ type: "REVALIDATE", ctx });
  }, [state.draft, teamPlayerIds, validatorPlayersById, tacticGate, dispatch]);

  // ---------------------------------------------------------------------
  // Validation → toast. The inline error banner above the pitch was
  // a debug-style block; the proper UX is to surface issues as a
  // toast. We only fire a toast for an error key we haven't
  // already announced in this session, so the user doesn't get
  // re-blasted on every re-render of the same bad lineup.
  // ---------------------------------------------------------------------
  const seenErrorKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const currentKeys = new Set(state.validation.errors.map((e) => e.key));
    const newKeys = [...currentKeys].filter(
      (k) => !seenErrorKeysRef.current.has(k),
    );
    for (const key of newKeys.slice(0, 3)) {
      const err = state.validation.errors.find((e) => e.key === key);
      if (err) {
        showToast(
          "warning",
          t(`validation.${err.key}` as never, err.params as never),
          "",
        );
      }
    }
    seenErrorKeysRef.current = currentKeys;
  }, [state.validation.errors, t]);

  /**
   * The standing reason the submit button is disabled, for the mobile bar.
   *
   * Different from the toast above: a toast announces an issue the moment it
   * appears and then fades, which is right for "you just did something
   * illegal". The bottom bar needs the opposite — a persistent sentence for as
   * long as the condition holds, because the button it explains is disabled
   * right next to it. A lock is not a validation error and is reported
   * separately by the countdown, so it is excluded here.
   */
  const firstBlocking = state.validation.errors[0];
  const blockedReason =
    firstBlocking && !state.lock.isLocked
      ? t(
          `validation.${firstBlocking.key}` as never,
          firstBlocking.params as never,
        )
      : null;

  // ---------------------------------------------------------------------
  // Shell position (desktop tabs / mobile steps) and drag state
  // ---------------------------------------------------------------------
  const viewport = useEditorViewport();
  const [tab, setTab] = useUrlTab();
  // Only fires when 加载 is actually opened — the fast path (阵容 straight to
  // submit) must not pay for five per-match tactics lookups.
  const recent = useRecentLineups(teamId, matchId, tab === "load");
  const drag = useEditorDrag();
  const resetDrag = drag.reset;

  /**
   * Switching view must clear the drag state first: the pitch (which owns
   * `dragOverSlot`) unmounts on the way out, so no dragend will ever arrive
   * and `isDragging` would stay true, dimming every card on the new tab.
   */
  const handleTabChange = useCallback(
    (next: Parameters<typeof setTab>[0]) => {
      resetDrag();
      setTab(next);
    },
    [resetDrag, setTab],
  );

  // ---------------------------------------------------------------------
  // Drop handlers
  // ---------------------------------------------------------------------
  const handlePitchDrop = useCallback(
    (toSlot: PitchSlot, playerId: number, fromSlot: PositionKey | null) => {
      if (state.lock.isLocked) return;
      const player = playersById.get(playerId);
      if (!player) return;
      if (toSlot === "GK" && !player.isGoalkeeper) {
        showToast("error", t("validation.gkOnlyInGk"), "");
        return;
      }
      if (toSlot !== "GK" && player.isGoalkeeper) {
        showToast("error", t("validation.outfieldersNotInGk"), "");
        return;
      }
      dispatch({ type: "ASSIGN_PITCH", from: fromSlot, to: toSlot, playerId });
    },
    [state.lock.isLocked, playersById, dispatch, t],
  );

  const handleBenchDrop = useCallback(
    (toSlot: BenchSlot, playerId: number, fromSlot: PositionKey | null) => {
      if (state.lock.isLocked) return;
      const player = playersById.get(playerId);
      if (!player) return;
      if (toSlot === "BENCH_GK" && !player.isGoalkeeper) {
        showToast("error", t("validation.benchGkOnly"), "");
        return;
      }
      if (toSlot !== "BENCH_GK" && player.isGoalkeeper) {
        showToast("error", t("validation.benchGkOnly"), "");
        return;
      }
      dispatch({ type: "ASSIGN_BENCH", from: fromSlot, to: toSlot, playerId });
    },
    [state.lock.isLocked, playersById, dispatch, t],
  );

  // ---------------------------------------------------------------------
  // Dimension change
  // ---------------------------------------------------------------------
  const isAttitudeRestricted =
    match.type === "friendly" ||
    match.type === "youth_league" ||
    Boolean(match.youthLeagueId);

  const handleDimensionChange = useCallback(
    (key: "pitchWidth" | "defensiveLine", value: string) => {
      if (state.lock.isLocked) return;
      dispatch({ type: "SET_DIMENSION", key, value: value as never });
    },
    [state.lock.isLocked, dispatch],
  );

  const handleMatchAttitudeChange = useCallback(
    (attitude: MatchAttitudeValue) => {
      if (state.lock.isLocked || isAttitudeRestricted) return;
      dispatch({ type: "SET_MATCH_ATTITUDE", attitude });
    },
    [state.lock.isLocked, isAttitudeRestricted, dispatch],
  );

  const handleTeamTacticChange = useCallback(
    (tactic: TeamTacticCodeValue | null) => {
      if (state.lock.isLocked) return;
      dispatch({ type: "SET_TEAM_TACTIC", tactic });
    },
    [state.lock.isLocked, dispatch],
  );

  const handleSetPieceTakerChange = useCallback(
    (role: "freeKick" | "penalty", playerId: number | null) => {
      if (state.lock.isLocked) return;
      dispatch({ type: "SET_SET_PIECE_TAKER", role, playerId });
    },
    [state.lock.isLocked, dispatch],
  );

  const handleInvalidSetPieceDrop = useCallback((reason: string) => {
    showToast("warning", reason, "");
  }, []);

  // ---------------------------------------------------------------------
  // Event handlers
  // ---------------------------------------------------------------------
  const handleAddSub = useCallback(() => {
    if (state.lock.isLocked) return;
    // Refuse to add a 4th voluntary sub. Blocking here (instead of letting the
    // validator catch it) keeps the draft clean: a rejected row would show as
    // a warning toast but still occupy the panel, and the submit path would
    // then refuse the whole form for a row the player never wanted.
    const subCount = state.draft.events.filter((e) => e.kind === "sub").length;
    if (subCount >= MAX_VOLUNTARY_SUBSTITUTIONS) {
      showToast(
        "error",
        t(
          "validation.tooManySubs" as never,
          { max: MAX_VOLUNTARY_SUBSTITUTIONS } as never,
        ),
        "",
      );
      return;
    }
    dispatch({
      type: "ADD_EVENT",
      // 0 = "not decided yet" — the card starts at 0 and the validator blocks
      // the submit until the manager picks a real minute.
      event: { kind: "sub", minute: 0, outId: 0, inId: 0 },
    });
  }, [state.lock.isLocked, state.draft.events, dispatch, t]);

  const handleAddMove = useCallback(() => {
    if (state.lock.isLocked) return;
    dispatch({
      type: "ADD_EVENT",
      event: { kind: "move", minute: 0, playerId: 0, toSlot: "CML" },
    });
  }, [state.lock.isLocked, dispatch]);

  // ---------------------------------------------------------------------
  // Preset handlers
  // ---------------------------------------------------------------------
  const [showSaveDialog, setShowSaveDialog] = React.useState(false);
  // Overwrite is confirmed in a dialog, and the dialog is mounted HERE rather
  // than inside PresetCard: the preset list lives in a .glass-panel, whose
  // backdrop-filter makes it the containing block for position:fixed children.
  const [overwriteTarget, setOverwriteTarget] = React.useState<Preset | null>(
    null,
  );

  const handleApplyPreset = useCallback(
    (preset: Preset) => {
      if (state.lock.isLocked) return;
      dispatch({ type: "APPLY_PRESET", preset: hydratePreset(preset) });
      showToast("success", t("submitSuccess"), preset.name);
    },
    [state.lock.isLocked, dispatch, t],
  );

  /**
   * Apply a past match's lineout. Marked dirty by the reducer: the player is
   * still expected to look at 阵容 and press 发出指令, and a silent "already
   * submitted" state would be a lie.
   */
  const handleApplyRecent = useCallback(
    (lineup: RecentLineup) => {
      if (state.lock.isLocked) return;
      dispatch({ type: "APPLY_LOADOUT", loadout: lineup.payload });
      showToast("success", t("load.applied"), lineup.opponentName);
      setTab("lineup");
    },
    [state.lock.isLocked, dispatch, setTab, t],
  );

  const handleDeletePreset = useCallback(
    async (preset: Preset) => {
      if (state.lock.isLocked) return;
      try {
        await api.presets.remove(teamId, preset.id);
        setPresets((prev) => prev.filter((p) => p.id !== preset.id));
        showToast("success", t("presets.delete"), preset.name);
      } catch (err) {
        showToast(
          "error",
          err instanceof Error ? err.message : "Delete failed",
          "",
        );
      }
    },
    [state.lock.isLocked, teamId, t],
  );

  const handleConfirmSavePreset = useCallback(
    async (name: string, isDefault: boolean) => {
      try {
        const { serializePreset } = await import("../api-helpers");
        const payload = serializePreset(
          name,
          isDefault,
          stateRef.current.draft,
        );
        const created = await api.presets.create(teamId, payload);
        setPresets((prev) => [created, ...prev]);
        setShowSaveDialog(false);
        showToast("success", t("presets.save"), name);
      } catch (err) {
        showToast(
          "error",
          err instanceof Error ? err.message : "Save failed",
          "",
        );
      }
    },
    [teamId, t],
  );

  /**
   * Overwrite an existing preset with the CURRENT draft, keeping its name and
   * default flag. The dialog is not involved: the name already exists, so the
   * only thing the manager can change here is the lineup on the pitch.
   */
  const handleOverwritePreset = useCallback(
    async (preset: Preset) => {
      if (state.lock.isLocked) return;
      try {
        const { serializePreset } = await import("../api-helpers");
        const payload = serializePreset(
          preset.name,
          preset.isDefault,
          stateRef.current.draft,
        );
        const updated = await api.presets.update(teamId, preset.id, payload);
        setPresets((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p)),
        );
        showToast("success", t("presets.overwritten"), preset.name);
      } catch (err) {
        showToast(
          "error",
          err instanceof Error ? err.message : "Overwrite failed",
          "",
        );
      }
    },
    [state.lock.isLocked, teamId, t],
  );

  /**
   * Make one preset the team default. Only the flag is sent: the API DTO is a
   * PartialType, and re-sending the current draft here would silently turn a
   * "set as default" click into an overwrite. The server unsets the previous
   * default in the same write.
   */
  const handleSetDefaultPreset = useCallback(
    async (preset: Preset) => {
      if (state.lock.isLocked || preset.isDefault) return;
      // Flip locally first: the round trip is invisible on a fast link but a
      // star that stays hollow for 200ms reads as "the click did nothing".
      setPresets((prev) => withDefault(prev, preset.id));
      try {
        await api.presets.update(teamId, preset.id, { isDefault: true });
        showToast("success", t("presets.defaultSet"), preset.name);
      } catch (err) {
        showToast(
          "error",
          err instanceof Error ? err.message : "Set default failed",
          "",
        );
        // Pull the server truth back so a rejected default cannot linger.
        try {
          setPresets(await api.presets.list(teamId));
        } catch {
          // Ignore: the toast already reported the failure.
        }
      }
    },
    [state.lock.isLocked, teamId, t],
  );

  // ---------------------------------------------------------------------
  // Submit
  // ---------------------------------------------------------------------
  const handleSubmit = useCallback(async () => {
    if (state.lock.isLocked || state.submit.isSubmitting) return;
    if (!state.validation.isValid) {
      const first = state.validation.errors[0];
      if (first) showToast("error", t(`validation.${first.key}` as never), "");
      return;
    }
    dispatch({ type: "SUBMIT_START" });
    try {
      const { serializeTactics } = await import("../api-helpers");
      const draftToSubmit = isAttitudeRestricted
        ? { ...stateRef.current.draft, matchAttitude: "normal" as const }
        : stateRef.current.draft;
      const payload = serializeTactics(matchId, teamId, draftToSubmit);
      await api.matches.submitTactics(matchId, payload);
      dispatch({ type: "SUBMIT_OK" });
      showToast(
        "success",
        t("submitSuccess"),
        t("submitSuccessDesc", {
          formation,
          events: state.draft.events.length,
        }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("submitError");
      dispatch({ type: "SUBMIT_ERR", message: msg });
      showToast("error", t("submitError"), msg);
    }
  }, [
    state.lock.isLocked,
    state.submit.isSubmitting,
    state.validation,
    state.draft.events.length,
    matchId,
    teamId,
    isAttitudeRestricted,
    dispatch,
    formation,
    t,
  ]);

  // ---------------------------------------------------------------------
  // Derived lists
  // ---------------------------------------------------------------------
  const benchMap: BenchMap = useMemo(() => {
    return {
      BENCH_GK: state.draft.bench.BENCH_GK ?? null,
      BENCH_CB: state.draft.bench.BENCH_CB ?? null,
      BENCH_FB: state.draft.bench.BENCH_FB ?? null,
      BENCH_W: state.draft.bench.BENCH_W ?? null,
      BENCH_CM: state.draft.bench.BENCH_CM ?? null,
      BENCH_FW: state.draft.bench.BENCH_FW ?? null,
    };
  }, [state.draft.bench]);

  const assignedIds = useMemo(() => {
    const s = new Set<number>();
    for (const id of Object.values(state.draft.lineup))
      if (id !== null && id !== undefined) s.add(id);
    for (const id of Object.values(state.draft.bench))
      if (id !== null && id !== undefined) s.add(id);
    return s;
  }, [state.draft]);

  const starters = useMemo(
    () =>
      players.filter(
        (p) =>
          state.draft.lineup[p.id as never] !== null &&
          state.draft.lineup[p.id as never] !== undefined,
      ),
    [players, state.draft.lineup],
  );
  // simpler: derive from ids in lineup only
  const starterIds = useMemo(
    () =>
      new Set(
        Object.values(state.draft.lineup).filter(
          (v): v is number => v !== null && v !== undefined,
        ) as number[],
      ),
    [state.draft.lineup],
  );
  const benchOnlyIds = useMemo(
    () =>
      new Set(
        Object.values(state.draft.bench).filter(
          (v): v is number => v !== null && v !== undefined,
        ) as number[],
      ),
    [state.draft.bench],
  );
  const startersList = useMemo(
    () => players.filter((p) => starterIds.has(p.id)),
    [players, starterIds],
  );
  const benchPlayersList = useMemo(
    () => players.filter((p) => benchOnlyIds.has(p.id)),
    [players, benchOnlyIds],
  );
  const pitchPlayers = startersList;

  // The header answers "which fixture, and when" — the formation and the
  // tactical dimensions are edited in 阵容 / 球队指示, so repeating them up
  // here only competed with the header's one loud element (发出指令).
  const competitionLabel = useMemo(() => {
    if (match.type === "cup" || match.cupId) return t("competition.cup");
    if (match.type === "playoff") return t("competition.playoff");
    if (match.type === "friendly") return t("competition.friendly");
    if (match.type === "tournament") return t("competition.tournament");
    if (match.type === "national_team") return t("competition.nationalTeam");
    return match.leagueName ?? t("competition.league");
  }, [match.type, match.cupId, match.leagueName, t]);

  // ---------------------------------------------------------------------
  // Loading / error
  // ---------------------------------------------------------------------
  if (!dataReady) {
    // V11: a centred spinner replaced the whole three-column layout with a
    // single dot, so the page visibly jumped when data landed. The skeleton
    // keeps the header, the tab bar and the two columns where they will be.
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-live="polite">
        <div className="glass-panel rounded-2xl h-[68px] animate-pulse" />
        <div className="flex items-center gap-2">
          <div className="h-9 w-24 rounded-lg bg-surface-container-low animate-pulse" />
          <div className="h-9 w-32 rounded-lg bg-surface-container-low animate-pulse" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">
          <div className="flex flex-col gap-3">
            <div className="h-9 rounded-lg bg-surface-container-low animate-pulse" />
            <div className="aspect-[3/4] max-h-[calc(100vh-260px)] rounded-2xl bg-surface-container-low animate-pulse" />
            <div className="h-[92px] rounded-2xl bg-surface-container-low animate-pulse" />
          </div>
          <div className="h-[520px] rounded-2xl bg-surface-container-low animate-pulse" />
        </div>
      </div>
    );
  }
  if (dataError) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center">
        <AppIcon name="error" className="text-3xl text-error mb-2 block" />
        <p className="font-label text-xs tracking-widest uppercase text-on-surface">
          {dataError}
        </p>
      </div>
    );
  }

  // ------------------------------------------------------------- shell
  // Mobile is a full-height app shell (page header and step bar fixed, only the
  // middle scrolls) so all three steps occupy the same box. With the page
  // scrolling instead, a 2000px lineup step and a 300px changes step give the
  // document two wildly different heights, and switching between them makes
  // the browser clamp the scroll offset — the whole page jumps.
  return (
    // 1040px, not 1120px: the roster rail is a fixed 380px inside this box,
    // so every pixel taken off the cap comes off the pitch column — which is
    // what the 3:4 pitch wanted, since at 1120px it ran taller than the
    // viewport on a 1440px screen. The rail itself is untouched.
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[1040px] flex-col gap-4 lg:h-auto">
      <EditorHeader
        homeTeamName={match.homeTeam?.name ?? "—"}
        awayTeamName={match.awayTeam?.name ?? "—"}
        matchType={match.type}
        cupRound={match.cupRound ?? null}
        competitionLabel={competitionLabel}
        scheduledAt={match.scheduledAt}
        locale={locale}
        isDirty={state.draft.isDirty}
        lock={state.lock}
        isSubmitting={state.submit.isSubmitting}
        canSubmit={state.validation.isValid && !state.lock.isLocked}
        onSubmit={handleSubmit}
        // On mobile the submit button lives in the sticky footer so it is
        // reachable from every step; a second one in the header would be two
        // primary buttons competing for the same thumb.
        showSubmit={viewport === "desktop"}
        center={
          viewport === "desktop" ? (
            <EditorTabs active={tab} onChange={handleTabChange} />
          ) : undefined
        }
      />
      {viewport === "mobile" ? (
        <EditorStepNav active={tab} onChange={handleTabChange} />
      ) : null}
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain lg:flex-none lg:overflow-visible"
        id="editor-tabpanel"
        role={viewport === "desktop" ? "tabpanel" : undefined}
        // All four steps are real tabpanels now: each one keeps the pitch and
        // swaps only its rail, so every step button does own the panel below it.
        aria-labelledby={
          viewport === "desktop" ? `editor-tab-${tab}` : undefined
        }
      >
        <EditorWorkspace
          loadPanel={
            <LoadStep
              presets={presets}
              activePresetId={state.draft.activePresetId}
              disabled={state.lock.isLocked}
              onApplyPreset={handleApplyPreset}
              onDeletePreset={handleDeletePreset}
              onOverwritePreset={setOverwriteTarget}
              onSetDefaultPreset={handleSetDefaultPreset}
              onSaveNew={() => setShowSaveDialog(true)}
              recent={recent.items}
              recentStatus={recent.status}
              recentError={recent.error}
              onApplyRecent={handleApplyRecent}
            />
          }
          reviewPanel={
            <ReviewIssues
              validation={state.validation}
              canSubmit={state.validation.isValid && !state.lock.isLocked}
              isSubmitting={state.submit.isSubmitting}
              showSubmit={viewport === "desktop"}
              onSubmit={handleSubmit}
              onGoTo={handleTabChange}
            />
          }
          view={viewport}
          tab={tab}
          lineup={state.draft.lineup}
          bench={benchMap}
          playersById={playersById}
          players={players}
          assignedPlayerIds={assignedIds}
          pitchWidth={state.draft.pitchWidth}
          defensiveLine={state.draft.defensiveLine}
          matchAttitude={state.draft.matchAttitude}
          attitudeRestricted={isAttitudeRestricted}
          onMatchAttitudeChange={handleMatchAttitudeChange}
          teamTactic={state.draft.teamTactic}
          onTeamTacticChange={handleTeamTacticChange}
          freeKickTakerId={state.draft.freeKickTakerId}
          penaltyTakerId={state.draft.penaltyTakerId}
          onSetPieceTakerChange={handleSetPieceTakerChange}
          onInvalidSetPieceDrop={handleInvalidSetPieceDrop}
          events={state.draft.events}
          starters={startersList}
          benchPlayers={benchPlayersList}
          pitchPlayers={pitchPlayers}
          density={density}
          onDensityChange={setDensity}
          isDragging={drag.isDragging}
          isLocked={state.lock.isLocked}
          onPitchDrop={handlePitchDrop}
          onBenchDrop={handleBenchDrop}
          onRemovePitch={(slot) => dispatch({ type: "REMOVE", slot })}
          onRemoveBench={(slot) => dispatch({ type: "REMOVE", slot })}
          onDimensionChange={handleDimensionChange}
          onAddSub={handleAddSub}
          onAddMove={handleAddMove}
          onUpdateEvent={(index, patch) =>
            dispatch({ type: "UPDATE_EVENT", index, patch })
          }
          onRemoveEvent={(index) => dispatch({ type: "REMOVE_EVENT", index })}
          onDragStart={drag.startFromSlot}
          onDragEnd={drag.end}
          onRosterDragStart={drag.startFromRoster}
        />
      </div>
      {viewport === "mobile" ? (
        <EditorActionBar
          active={tab}
          onChange={handleTabChange}
          onSubmit={handleSubmit}
          canSubmit={state.validation.isValid && !state.lock.isLocked}
          isSubmitting={state.submit.isSubmitting}
          blockedReason={blockedReason}
        />
      ) : null}
      <ToastHost />
      {overwriteTarget && (
        <OverwritePresetDialog
          presetName={overwriteTarget.name}
          onCancel={() => setOverwriteTarget(null)}
          onConfirm={() => {
            void handleOverwritePreset(overwriteTarget);
            setOverwriteTarget(null);
          }}
        />
      )}
      {showSaveDialog && (
        <SavePresetDialogComponent
          onCancel={() => setShowSaveDialog(false)}
          onConfirm={handleConfirmSavePreset}
        />
      )}
    </div>
  );
}

// ============================================================================
// Toast helper — emits a CustomEvent picked up by app's toast system (if any)
// ============================================================================

/**
 * Local mirror of the server's default handling: exactly one preset carries the
 * flag, and the default sorts first — same order as `PresetService.findAll`
 * (`order: { isDefault: 'DESC', createdAt: 'DESC' }`).
 */
function withDefault(presets: Preset[], defaultId: string): Preset[] {
  return presets
    .map((preset) =>
      preset.id === defaultId
        ? { ...preset, isDefault: true }
        : preset.isDefault
          ? { ...preset, isDefault: false }
          : preset,
    )
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

function showToast(
  level: "success" | "error" | "warning" | "info",
  title: string,
  message: string,
) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("goalxi:toast", { detail: { level, title, message } }),
  );
}

// ============================================================================
// Local save dialog wrapper (lazy import to keep this file readable)
// ============================================================================

const SavePresetDialogComponent = React.lazy(() =>
  import("../presets/SavePresetDialog").then((m) => ({
    default: m.SavePresetDialog,
  })),
);

/**
 * use-tactics-state.ts — useReducer + selectors for the tactics editor.
 *
 * The reducer is pure (no React imports) so it can be unit-tested directly.
 * The `useTacticsState` hook wires it up with an initial state and exposes
 * dispatch + memoized helpers.
 */

import { useCallback, useMemo, useReducer } from 'react';
import {
  type BenchSlot,
  type DefensiveLineValue,
  type EditorState,
  type LineupMap,
  type LockState,
  type MatchAttitudeValue,
  type PitchSlot,
  type PitchWidthValue,
  type PositionKey,
  type TacticalEvent,
  type TacticsDraft,
  type TeamTacticCodeValue,
  createEmptyDraft,
  LOCK_THRESHOLD_MINUTES,
  sortEventsByMinute,
} from './types';
import {
  type ValidationContext,
  type ValidationResult,
  validateLineup,
} from './lineup-validator';

// ============================================================================
// Hydration payload
// ============================================================================

/**
 * Shape of a single team's tactics as returned by the backend
 * `GET /matches/:matchId/tactics` endpoint, slimmed for hydration.
 */
export interface HydratePayload {
  lineup: Record<string, number>;        // slot → playerId
  pitchWidth: PitchWidthValue;
  defensiveLine: DefensiveLineValue;
  matchAttitude?: MatchAttitudeValue;
  /** `null` is "no tactic", the state every pre-feature row is in. */
  teamTactic?: TeamTacticCodeValue | null;
  freeKickTakerId?: number | null;
  penaltyTakerId?: number | null;
  substitutions: Array<{ minute: number; out: number; in: number; condition?: string }> | null;
  instructions: {
    moves?: Array<{ minute: number; player: number; position: string; condition?: string }>;
    tacticChanges?: Array<{
      minute: number;
      defensiveLine?: DefensiveLineValue;
      pitchWidth?: PitchWidthValue;
      condition?: string;
    }>;
  } | null;
  presetId: number | null;
}

export interface PresetPayload {
  id: number;
  name: string;
  isDefault: boolean;
  formation: string;
  lineup: Record<string, number>;
  teamTactic?: TeamTacticCodeValue | null;
  freeKickTakerId?: number | null;
  penaltyTakerId?: number | null;
  substitutions: Array<{ minute: number; out: number; in: number; condition?: string }> | null;
  instructions: {
    moves?: Array<{ minute: number; player: number; position: string; condition?: string }>;
    tacticChanges?: Array<{
      minute: number;
      defensiveLine?: DefensiveLineValue;
      pitchWidth?: PitchWidthValue;
      condition?: string;
    }>;
  } | null;
}

// ============================================================================
// Actions
// ============================================================================

export type Action =
  | { type: 'HYDRATE'; payload: HydratePayload }
  | { type: 'ASSIGN_PITCH'; from: PositionKey | null; to: PitchSlot; playerId: number }
  | { type: 'ASSIGN_BENCH'; from: PositionKey | null; to: BenchSlot; playerId: number }
  | { type: 'REMOVE'; slot: PositionKey }
  | { type: 'ADD_EVENT'; event: TacticalEvent }
  | { type: 'UPDATE_EVENT'; index: number; patch: Partial<TacticalEvent> }
  | { type: 'REMOVE_EVENT'; index: number }
  | { type: 'SET_DIMENSION'; key: 'pitchWidth' | 'defensiveLine'; value: PitchWidthValue | DefensiveLineValue }
  | { type: 'SET_MATCH_ATTITUDE'; attitude: MatchAttitudeValue }
  | { type: 'SET_TEAM_TACTIC'; tactic: TeamTacticCodeValue | null }
  | { type: 'SET_SET_PIECE_TAKER'; role: 'freeKick' | 'penalty'; playerId: number | null }
  | { type: 'SET_PRESET'; id: number | null }
  | { type: 'TICK_LOCK'; now: number; scheduledAt: string }
  | { type: 'SUBMIT_START' }
  | { type: 'SUBMIT_OK' }
  | { type: 'SUBMIT_ERR'; message: string }
  | { type: 'APPLY_PRESET'; preset: PresetPayload }
  /** Apply a whole saved lineout (a recent match's tactics) — lineup, bench,
   *  shape and tactic plan in one step, marked as an unsaved change. */
  | { type: 'APPLY_LOADOUT'; loadout: HydratePayload }
  | { type: 'REVALIDATE'; ctx: ValidationContext };

// ============================================================================
// Initial state factory
// ============================================================================

export function createInitialState(
  initialLock: LockState,
): EditorState {
  return {
    draft: createEmptyDraft(),
    lock: initialLock,
    validation: { errors: [], isValid: false },
    submit: { isSubmitting: false, error: null },
  };
}

/** Compute the initial lock state from a match's scheduled time + status. */
export function computeLockState(
  matchStatus: EditorState['lock']['matchStatus'],
  scheduledAtIso: string,
  nowMs: number = Date.now(),
): LockState {
  const scheduledMs = new Date(scheduledAtIso).getTime();
  const lockMs = scheduledMs - LOCK_THRESHOLD_MINUTES * 60 * 1000;
  const countdownSeconds = Math.max(0, Math.floor((lockMs - nowMs) / 1000));
  const isLocked = matchStatus !== 'scheduled' || nowMs >= lockMs;
  return {
    isLocked,
    countdownSeconds,
    matchStatus,
  };
}

// ============================================================================
// Reducer
// ============================================================================

/**
 * Monotonic counter for client-side event ids. Deliberately module-level and
 * deliberately not derived from the event payload: two identical planned subs
 * are legal, and they still need distinct identities.
 */
let eventIdSeq = 0;
function nextEventId(): string {
  eventIdSeq += 1;
  return `event-${eventIdSeq}`;
}

export function reducer(state: EditorState, action: Action): EditorState {
  switch (action.type) {
    case 'HYDRATE': {
      const { payload } = action;
      const lineup: LineupMap = {};
      const bench: Partial<Record<BenchSlot, number>> = {};
      for (const [slot, playerId] of Object.entries(payload.lineup)) {
        if (slot.startsWith('BENCH_')) {
          bench[slot as BenchSlot] = playerId;
        } else {
          lineup[slot as PitchSlot] = playerId;
        }
      }
      const events: TacticalEvent[] = [];
      if (payload.substitutions) {
        for (const s of payload.substitutions) {
          events.push({
            kind: 'sub',
            id: nextEventId(),
            minute: s.minute,
            outId: s.out,
            inId: s.in,
            ...(s.condition ? { condition: s.condition as TacticalEvent['condition'] } : {}),
          });
        }
      }
      if (payload.instructions?.moves) {
        for (const m of payload.instructions.moves) {
          events.push({
            kind: 'move',
            id: nextEventId(),
            minute: m.minute,
            playerId: m.player,
            toSlot: m.position as PositionKey,
            ...(m.condition ? { condition: m.condition as TacticalEvent['condition'] } : {}),
          });
        }
      }
      if (payload.instructions?.tacticChanges) {
        for (const tc of payload.instructions.tacticChanges) {
          events.push({
            kind: 'tactic',
            id: nextEventId(),
            minute: tc.minute,
            ...(tc.defensiveLine ? { defensiveLine: tc.defensiveLine } : {}),
            ...(tc.pitchWidth ? { pitchWidth: tc.pitchWidth } : {}),
            ...(tc.condition ? { condition: tc.condition as TacticalEvent['condition'] } : {}),
          });
        }
      }
      return {
        ...state,
        draft: {
          lineup,
          bench,
          events: sortEventsByMinute(events),
          pitchWidth: payload.pitchWidth,
          defensiveLine: payload.defensiveLine,
          matchAttitude: payload.matchAttitude ?? 'normal',
          teamTactic: payload.teamTactic ?? null,
          freeKickTakerId: sanitizeOnPitchOutfieldTaker(payload.freeKickTakerId, lineup),
          penaltyTakerId: sanitizeOnPitchOutfieldTaker(payload.penaltyTakerId, lineup),
          activePresetId: payload.presetId,
          isDirty: false,
        },
      };
    }

    case 'ASSIGN_PITCH': {
      const { from, to, playerId } = action;
      return movePlayer(state, from, to, playerId, 'pitch');
    }

    case 'ASSIGN_BENCH': {
      const { from, to, playerId } = action;
      return movePlayer(state, from, to, playerId, 'bench');
    }

    case 'REMOVE': {
      const { slot } = action;
      if (slot.startsWith('BENCH_')) {
        const bench = { ...state.draft.bench };
        delete bench[slot as BenchSlot];
        return markDirty({ ...state, draft: { ...state.draft, bench } });
      }
      const lineup = { ...state.draft.lineup };
      delete lineup[slot as PitchSlot];
      return markDirty({
        ...state,
        draft: {
          ...state.draft,
          lineup,
          freeKickTakerId: sanitizeOnPitchOutfieldTaker(state.draft.freeKickTakerId, lineup),
          penaltyTakerId: sanitizeOnPitchOutfieldTaker(state.draft.penaltyTakerId, lineup),
        },
      });
    }

    case 'ADD_EVENT': {
      const events = sortEventsByMinute([...state.draft.events, action.event]);
      return markDirty({ ...state, draft: { ...state.draft, events } });
    }

    case 'UPDATE_EVENT': {
      const events = state.draft.events.map((e, i) => {
        if (i !== action.index) return e;
        // When the caller flips `kind` (sub ↔ move) we discard the
        // previous player/position fields so the row starts clean, but
        // we keep the condition (a planned sub can be retargeted as a
        // move without losing its trigger rule).
        if (action.patch.kind && action.patch.kind !== e.kind) {
          return {
            kind: action.patch.kind,
            minute: action.patch.minute ?? e.minute,
            ...(e.condition ? { condition: e.condition } : {}),
          } as TacticalEvent;
        }
        return { ...e, ...action.patch } as TacticalEvent;
      });
      return markDirty({ ...state, draft: { ...state.draft, events: sortEventsByMinute(events) } });
    }

    case 'REMOVE_EVENT': {
      const events = state.draft.events.filter((_, i) => i !== action.index);
      return markDirty({ ...state, draft: { ...state.draft, events } });
    }

    case 'SET_DIMENSION': {
      const draft = { ...state.draft, [action.key]: action.value };
      return markDirty({ ...state, draft: draft as TacticsDraft });
    }

    case 'SET_MATCH_ATTITUDE': {
      if (state.draft.matchAttitude === action.attitude) return state;
      const draft = { ...state.draft, matchAttitude: action.attitude };
      return markDirty({ ...state, draft });
    }

    case 'SET_TEAM_TACTIC': {
      if (state.draft.teamTactic === action.tactic) return state;
      const draft = { ...state.draft, teamTactic: action.tactic };
      return markDirty({ ...state, draft });
    }

    case 'SET_SET_PIECE_TAKER': {
      const key = action.role === 'freeKick' ? 'freeKickTakerId' : 'penaltyTakerId';
      const nextId =
        action.playerId === null
          ? null
          : sanitizeOnPitchOutfieldTaker(action.playerId, state.draft.lineup);
      if (state.draft[key] === nextId) return state;
      return markDirty({ ...state, draft: { ...state.draft, [key]: nextId } });
    }

    case 'SET_PRESET': {
      return { ...state, draft: { ...state.draft, activePresetId: action.id } };
    }

    case 'TICK_LOCK': {
      const scheduledMs = new Date(action.scheduledAt).getTime();
      const lockMs = scheduledMs - LOCK_THRESHOLD_MINUTES * 60 * 1000;
      const countdownSeconds = Math.max(0, Math.floor((lockMs - action.now) / 1000));
      const isLocked = state.lock.matchStatus !== 'scheduled' || action.now >= lockMs;
      if (
        state.lock.countdownSeconds === countdownSeconds &&
        state.lock.isLocked === isLocked
      ) {
        return state;
      }
      return { ...state, lock: { ...state.lock, countdownSeconds, isLocked } };
    }

    case 'SUBMIT_START': {
      return { ...state, submit: { isSubmitting: true, error: null } };
    }

    case 'SUBMIT_OK': {
      return { ...state, submit: { isSubmitting: false, error: null }, draft: { ...state.draft, isDirty: false } };
    }

    case 'SUBMIT_ERR': {
      return { ...state, submit: { isSubmitting: false, error: action.message } };
    }

    case 'APPLY_PRESET': {
      const lineup: LineupMap = {};
      const bench: Partial<Record<BenchSlot, number>> = {};
      for (const [slot, playerId] of Object.entries(action.preset.lineup)) {
        if (slot.startsWith('BENCH_')) {
          bench[slot as BenchSlot] = playerId;
        } else {
          lineup[slot as PitchSlot] = playerId;
        }
      }
      const events: TacticalEvent[] = [];
      if (action.preset.substitutions) {
        for (const s of action.preset.substitutions) {
          events.push({
            kind: 'sub',
            id: nextEventId(),
            minute: s.minute,
            outId: s.out,
            inId: s.in,
            ...(s.condition ? { condition: s.condition as TacticalEvent['condition'] } : {}),
          });
        }
      }
      if (action.preset.instructions?.moves) {
        for (const m of action.preset.instructions.moves) {
          events.push({
            kind: 'move',
            id: nextEventId(),
            minute: m.minute,
            playerId: m.player,
            toSlot: m.position as PositionKey,
            ...(m.condition ? { condition: m.condition as TacticalEvent['condition'] } : {}),
          });
        }
      }
      if (action.preset.instructions?.tacticChanges) {
        for (const tc of action.preset.instructions.tacticChanges) {
          events.push({
            kind: 'tactic',
            id: nextEventId(),
            minute: tc.minute,
            ...(tc.defensiveLine ? { defensiveLine: tc.defensiveLine } : {}),
            ...(tc.pitchWidth ? { pitchWidth: tc.pitchWidth } : {}),
            ...(tc.condition ? { condition: tc.condition as TacticalEvent['condition'] } : {}),
          });
        }
      }
      return {
        ...state,
        draft: {
          lineup,
          bench,
          events: sortEventsByMinute(events),
          pitchWidth: state.draft.pitchWidth,
          defensiveLine: state.draft.defensiveLine,
          matchAttitude: state.draft.matchAttitude,
          teamTactic: action.preset.teamTactic ?? null,
          freeKickTakerId: sanitizeOnPitchOutfieldTaker(action.preset.freeKickTakerId, lineup),
          penaltyTakerId: sanitizeOnPitchOutfieldTaker(action.preset.penaltyTakerId, lineup),
          activePresetId: action.preset.id,
          isDirty: false,
        },
      };
    }

    case 'APPLY_LOADOUT': {
      // Reuses HYDRATE for the field mapping, then flags the draft dirty: a
      // recent lineout is a starting point the player still has to submit,
      // unlike the server snapshot HYDRATE restores when the page loads.
      const hydrated = reducer(state, { type: 'HYDRATE', payload: action.loadout });
      return { ...hydrated, draft: { ...hydrated.draft, isDirty: true } };
    }

    case 'REVALIDATE': {
      const result: ValidationResult = validateLineup(action.ctx);
      if (
        result.isValid === state.validation.isValid &&
        sameErrorKeys(result.errors, state.validation.errors) &&
        sameErrorKeys(result.warnings ?? [], state.validation.warnings ?? [])
      ) {
        return state;
      }
      return { ...state, validation: result };
    }
  }
}

// ============================================================================
// Internal helpers
// ============================================================================

type Destination = 'pitch' | 'bench';

function movePlayer(
  state: EditorState,
  from: PositionKey | null,
  to: PositionKey,
  playerId: number,
  destination: Destination,
): EditorState {
  if (from && from === to) return state;

  const lineup = { ...state.draft.lineup };
  const bench = { ...state.draft.bench };

  // Capture whoever currently occupies the destination slot so slot-to-slot
  // drags (pitch ↔ pitch, bench ↔ bench, pitch ↔ bench) swap cleanly instead
  // of discarding the displaced player.
  const displacedId =
    destination === 'pitch'
      ? (lineup[to as PitchSlot] ?? null)
      : (bench[to as BenchSlot] ?? null);

  // Remove from source
  if (from) {
    if (from.startsWith('BENCH_')) {
      delete bench[from as BenchSlot];
    } else {
      delete lineup[from as PitchSlot];
    }
  }

  // If player was elsewhere on the pitch/bench, clear that too (best-effort dedup)
  for (const [slot, id] of Object.entries(lineup) as [PitchSlot, number | undefined][]) {
    if (id === playerId && slot !== to) delete lineup[slot];
  }
  for (const [slot, id] of Object.entries(bench) as [BenchSlot, number | undefined][]) {
    if (id === playerId && slot !== to) delete bench[slot];
  }

  // Place dragged player at destination
  if (destination === 'pitch') {
    lineup[to as PitchSlot] = playerId;
  } else {
    bench[to as BenchSlot] = playerId;
  }

  // Move displaced occupant into the source slot when dragging between two slots
  if (from && displacedId != null && displacedId !== playerId) {
    if (from.startsWith('BENCH_')) {
      bench[from as BenchSlot] = displacedId;
    } else {
      lineup[from as PitchSlot] = displacedId;
    }
  }

  return markDirty({
    ...state,
    draft: {
      ...state.draft,
      lineup,
      bench,
      freeKickTakerId: sanitizeOnPitchOutfieldTaker(state.draft.freeKickTakerId, lineup),
      penaltyTakerId: sanitizeOnPitchOutfieldTaker(state.draft.penaltyTakerId, lineup),
    },
  });
}

function sanitizeOnPitchOutfieldTaker(
  takerId: number | null | undefined,
  lineup: LineupMap,
): number | null {
  if (takerId == null) return null;
  for (const [slot, id] of Object.entries(lineup) as [PitchSlot, number | null | undefined][]) {
    if (slot !== 'GK' && id === takerId) return takerId;
  }
  return null;
}

function markDirty(state: EditorState): EditorState {
  if (state.draft.isDirty) return state;
  return { ...state, draft: { ...state.draft, isDirty: true } };
}

function sameErrorKeys(a: { key: string }[], b: { key: string }[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.key !== b[i]!.key) return false;
  }
  return true;
}

// ============================================================================
// Selectors
// ============================================================================

export function selectFormation(draft: TacticsDraft): string {
  // Defenders: back line only (LB, CBL-3, RB, LWB, RWB). GK is excluded from this count.
  const defenders = ['LB', 'CBL', 'CB', 'CBR', 'RB', 'LWB', 'RWB'].filter(
    (s) => draft.lineup[s as PitchSlot],
  ).length;
  // Midfielders: DMFL-3, CML-3, CAML-3, LM, RM
  const midfielders = ['DMFL', 'DMF', 'DMFR', 'CML', 'CM', 'CMR', 'CAML', 'CAM', 'CAMR', 'LM', 'RM'].filter(
    (s) => draft.lineup[s as PitchSlot],
  ).length;
  // Attackers: LW, RW, CFL, CF, CFR
  const attackers = ['LW', 'RW', 'CFL', 'CF', 'CFR'].filter(
    (s) => draft.lineup[s as PitchSlot],
  ).length;
  return `${defenders}-${midfielders}-${attackers}`;
}

export function selectIsGkPlaced(draft: TacticsDraft): boolean {
  return Boolean(draft.lineup.GK);
}

export function selectUnassignedPlayerIds(
  draft: TacticsDraft,
  allPlayerIds: readonly number[],
): number[] {
  const assigned = new Set<number>();
  for (const id of Object.values(draft.lineup)) if (id) assigned.add(id);
  for (const id of Object.values(draft.bench)) if (id) assigned.add(id);
  return allPlayerIds.filter((id) => !assigned.has(id));
}

// ============================================================================
// Hook
// ============================================================================

export interface UseTacticsStateOptions {
  initialLock: LockState;
}

export interface UseTacticsStateResult {
  state: EditorState;
  dispatch: React.Dispatch<Action>;
  // Memoized selectors
  formation: string;
  isGkPlaced: boolean;
}

export function useTacticsState(opts: UseTacticsStateOptions): UseTacticsStateResult {
  const [state, dispatch] = useReducer(reducer, opts.initialLock, createInitialState);

  const formation = useMemo(() => selectFormation(state.draft), [state.draft]);
  const isGkPlaced = useMemo(() => selectIsGkPlaced(state.draft), [state.draft]);

  return useCallback(
    () => ({ state, dispatch, formation, isGkPlaced }),
    [state, formation, isGkPlaced],
  )();
}

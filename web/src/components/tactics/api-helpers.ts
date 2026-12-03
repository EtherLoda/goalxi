/**
 * api-helpers.ts — pure serialization helpers between editor draft and API payloads.
 *
 * - `serializeTactics`: draft → `SubmitTacticsReqDto` body
 * - `hydrateDraft`: server `TacticsResDto` → `HydratePayload` for reducer HYDRATE
 * - `serializePreset`: draft → `CreatePresetReqDto` body
 *
 * No React, no fetch. The actual `api.matches.submitTactics(...)` call lives in
 * the page component so the helpers can be reused by both the submit button
 * handler and the apply-preset handler.
 */

import type {
  TacticsDraft,
  TacticalEvent,
  PositionKey,
  PitchSlot,
  BenchSlot,
  TeamTacticCodeValue,
  MatchAttitudeValue,
  DefensiveLineValue,
  PitchWidthValue,
} from './types';
import {
  ALL_POSITION_KEY_SET,
  BENCH_SLOT_SET,
  DEFENSIVE_LINE_VALUES,
  PITCH_SLOT_SET,
  PITCH_WIDTH_VALUES,
} from './types';
import type { HydratePayload, PresetPayload } from './use-tactics-state';

// ============================================================================
// Backend payload shapes (mirror SubmitTacticsReqDto, CreatePresetReqDto)
// ============================================================================

export interface TacticChangePayloadEntry {
  minute: number;
  defensiveLine?: DefensiveLineValue;
  pitchWidth?: PitchWidthValue;
  condition?: string;
}

export interface InstructionsPayload {
  moves: Array<{ minute: number; player: number; position: string; condition?: string }>;
  tacticChanges?: TacticChangePayloadEntry[];
}

export interface SubmitTacticsPayload {
  teamId: number;
  formation: string;
  lineup: Record<string, number>;
  pitchWidth: 'narrow' | 'balanced' | 'wide';
  defensiveLine: 'low' | 'mid' | 'high';
  matchAttitude: MatchAttitudeValue;
  /**
   * `null` clears any previously stored tactic; omitting the field keeps
   * it. The editor always sends it explicitly so "no tactic" is a
   * deliberate state rather than a stale one.
   */
  teamTactic: TeamTacticCodeValue | null;
  freeKickTakerId: number | null;
  penaltyTakerId: number | null;
  substitutions: Array<{ minute: number; out: number; in: number; condition?: string }>;
  instructions: InstructionsPayload;
  presetId: number | null;
}

export interface CreatePresetPayload {
  name: string;
  formation: string;
  lineup: Record<string, number>;
  isDefault: boolean;
  teamTactic?: TeamTacticCodeValue | null;
  freeKickTakerId?: number | null;
  penaltyTakerId?: number | null;
  substitutions: Array<{ minute: number; out: number; in: number; condition?: string }> | null;
  instructions: InstructionsPayload | null;
}

// ============================================================================
// Formation computation (mirror of selectFormation, but standalone for serialization)
// ============================================================================

export function computeFormation(lineup: TacticsDraft['lineup']): string {
  // Defenders: back line only (LB, CBL-3, RB, LWB, RWB). GK is excluded.
  const defenders = ['LB', 'CBL', 'CB', 'CBR', 'RB', 'LWB', 'RWB'].filter(
    (s) => lineup[s as keyof TacticsDraft['lineup']],
  ).length;
  // Midfielders: DMFL-3, CML-3, CAML-3, LM, RM
  const midfielders = ['DMFL', 'DMF', 'DMFR', 'CML', 'CM', 'CMR', 'CAML', 'CAM', 'CAMR', 'LM', 'RM'].filter(
    (s) => lineup[s as keyof TacticsDraft['lineup']],
  ).length;
  // Attackers: LW, RW, CFL, CF, CFR
  const attackers = ['LW', 'RW', 'CFL', 'CF', 'CFR'].filter(
    (s) => lineup[s as keyof TacticsDraft['lineup']],
  ).length;
  return `${defenders}-${midfielders}-${attackers}`;
}

// ============================================================================
// Lineup flattening
// ============================================================================

/**
 * Flatten pitch + bench into a single `slot → playerId` map for the backend.
 * Strips slot aliases (frontend `CD`/etc) — backend uses canonical keys.
 */
export function flattenLineup(draft: TacticsDraft): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [slot, id] of Object.entries(draft.lineup)) {
    if (id) out[slot] = id;
  }
  for (const [slot, id] of Object.entries(draft.bench)) {
    if (id) out[slot] = id;
  }
  return out;
}

// ============================================================================
// Event flattening
// ============================================================================

function flattenEvents(events: TacticalEvent[]): {
  substitutions: SubmitTacticsPayload['substitutions'];
  moves: InstructionsPayload['moves'];
  tacticChanges: TacticChangePayloadEntry[];
} {
  const substitutions: SubmitTacticsPayload['substitutions'] = [];
  const moves: InstructionsPayload['moves'] = [];
  const tacticChanges: TacticChangePayloadEntry[] = [];
  for (const e of events) {
    // `always` is the implicit default — skip it to keep payloads small.
    const cond = e.condition && e.condition !== 'always' ? e.condition : undefined;
    if (e.kind === 'sub') {
      const entry: { minute: number; out: number; in: number; condition?: string } = {
        minute: e.minute,
        out: e.outId,
        in: e.inId,
      };
      if (cond) entry.condition = cond;
      substitutions.push(entry);
    } else if (e.kind === 'move') {
      const entry: { minute: number; player: number; position: string; condition?: string } = {
        minute: e.minute,
        player: e.playerId,
        position: e.toSlot as string,
      };
      if (cond) entry.condition = cond;
      moves.push(entry);
    } else if (e.kind === 'tactic') {
      const entry: TacticChangePayloadEntry = { minute: e.minute };
      if (e.defensiveLine) entry.defensiveLine = e.defensiveLine;
      if (e.pitchWidth) entry.pitchWidth = e.pitchWidth;
      if (cond) entry.condition = cond;
      tacticChanges.push(entry);
    }
  }
  return { substitutions, moves, tacticChanges };
}

// ============================================================================
// Serialization
// ============================================================================

export function serializeTactics(
  matchId: number | string,
  teamId: number,
  draft: TacticsDraft,
): SubmitTacticsPayload & { _matchId: number | string } {
  const { substitutions, moves, tacticChanges } = flattenEvents(draft.events);
  const instructions: InstructionsPayload =
    tacticChanges.length > 0 ? { moves, tacticChanges } : { moves };
  return {
    _matchId: matchId,
    teamId,
    formation: computeFormation(draft.lineup),
    lineup: flattenLineup(draft),
    pitchWidth: draft.pitchWidth,
    defensiveLine: draft.defensiveLine,
    matchAttitude: draft.matchAttitude,
    teamTactic: draft.teamTactic,
    freeKickTakerId: draft.freeKickTakerId,
    penaltyTakerId: draft.penaltyTakerId,
    substitutions,
    instructions,
    presetId: draft.activePresetId,
  };
}

export function serializePreset(
  name: string,
  isDefault: boolean,
  draft: TacticsDraft,
): CreatePresetPayload {
  const { substitutions, moves, tacticChanges } = flattenEvents(draft.events);
  const instructions: InstructionsPayload | null =
    moves.length > 0 || tacticChanges.length > 0
      ? {
          moves,
          ...(tacticChanges.length > 0 ? { tacticChanges } : {}),
        }
      : null;
  return {
    name,
    formation: computeFormation(draft.lineup),
    lineup: flattenLineup(draft),
    isDefault,
    ...(draft.freeKickTakerId != null ? { freeKickTakerId: draft.freeKickTakerId } : {}),
    ...(draft.penaltyTakerId != null ? { penaltyTakerId: draft.penaltyTakerId } : {}),
    substitutions: substitutions.length > 0 ? substitutions : null,
    instructions,
  };
}

// ============================================================================
// Hydration (server → client draft)
// ============================================================================

/**
 * Legacy short position codes that older auto-generated lineups / presets /
 * match instructions may still carry. We map them onto the canonical slot
 * keys the editor understands so existing seeded data hydrates cleanly.
 *
 * The mapping is intentionally idempotent: any canonical key that is
 * already valid is returned unchanged.
 */
const LEGACY_SLOT_ALIASES: Readonly<Record<string, PitchSlot>> = {
  // Defense
  CB: 'CBL',
  CDL: 'CBL',
  CDR: 'CBR',
  CD: 'CB',
  // Midfield
  CM: 'CML',
  CML: 'CML',
  CMR: 'CMR',
  DM: 'DMFL',
  DML: 'DMFL',
  DMR: 'DMFR',
  CDM: 'DMF',
  AM: 'CAML',
  AML: 'CAML',
  AMR: 'CAMR',
  CAM: 'CAM',
  // Forwards
  ST: 'CF',
  // Wide positions
  WML: 'LM',
  WMR: 'RM',
  WB: 'LWB',
  WBL: 'LWB',
  WBR: 'RWB',
};

/**
 * Coerce a server-provided slot key into a valid pitch slot. Returns
 * `null` for keys we cannot map (caller decides whether to drop or surface).
 *
 * Exported so consumers outside the editor (e.g. `match-pitch-data.ts`
 * resolving snapshot position keys) can reuse the same alias table
 * without duplicating it.
 */
export function toPitchSlot(raw: string): PitchSlot | null {
  if (PITCH_SLOT_SET.has(raw as PitchSlot)) return raw as PitchSlot;
  const aliased = LEGACY_SLOT_ALIASES[raw];
  return aliased ?? null;
}

/**
 * Coerce a server-provided move-target slot into a valid position key.
 * Falls back to `CF` for the common `ST` case; returns `null` only for
 * keys we genuinely cannot interpret.
 */
function toPositionKey(raw: string): PositionKey | null {
  if (ALL_POSITION_KEY_SET.has(raw as PositionKey)) return raw as PositionKey;
  const aliased = LEGACY_SLOT_ALIASES[raw];
  if (aliased) return aliased;
  return null;
}

/**
 * Normalize a raw lineup map (slot → playerId) from the server:
 *   - map legacy short codes to canonical slot keys
 *   - drop bench entries that cannot be interpreted
 *   - drop pitch entries that cannot be interpreted
 *
 * Exported for unit tests and reuse in the preset hydration path.
 */
export function normalizeLineup(
  raw: Record<string, number>,
): { pitch: Partial<Record<PitchSlot, number>>; bench: Partial<Record<BenchSlot, number>> } {
  const pitch: Partial<Record<PitchSlot, number>> = {};
  const bench: Partial<Record<BenchSlot, number>> = {};
  for (const [key, playerId] of Object.entries(raw)) {
    if (!playerId) continue;
    if (key.startsWith('BENCH_')) {
      if (BENCH_SLOT_SET.has(key as BenchSlot)) bench[key as BenchSlot] = playerId;
      continue;
    }
    const slot = toPitchSlot(key);
    if (slot) pitch[slot] = playerId;
  }
  return { pitch, bench };
}

function normalizeTacticChanges(
  raw:
    | Array<{
        minute: number;
        defensiveLine?: string;
        pitchWidth?: string;
        condition?: string;
      }>
    | undefined,
): TacticChangePayloadEntry[] {
  if (!raw || raw.length === 0) return [];
  const validLines = new Set<string>(DEFENSIVE_LINE_VALUES);
  const validWidths = new Set<string>(PITCH_WIDTH_VALUES);
  const out: TacticChangePayloadEntry[] = [];
  for (const tc of raw) {
    const defensiveLine =
      tc.defensiveLine && validLines.has(tc.defensiveLine)
        ? (tc.defensiveLine as DefensiveLineValue)
        : undefined;
    const pitchWidth =
      tc.pitchWidth && validWidths.has(tc.pitchWidth)
        ? (tc.pitchWidth as PitchWidthValue)
        : undefined;
    if (!defensiveLine && !pitchWidth) continue;
    const entry: TacticChangePayloadEntry = { minute: tc.minute };
    if (defensiveLine) entry.defensiveLine = defensiveLine;
    if (pitchWidth) entry.pitchWidth = pitchWidth;
    if (tc.condition) entry.condition = tc.condition;
    out.push(entry);
  }
  return out;
}

/**
 * Convert a backend `TacticsResDto` into a `HydratePayload` for the reducer.
 * The reducer's HYDRATE action separates pitch/bench slots internally.
 *
 * Accepts `null` to return a sensible empty draft (no tactics submitted yet).
 */
export function hydrateTactics(
  tactics:
    | {
        formation: string;
        lineup: Record<string, number>;
        pitchWidth: 'narrow' | 'balanced' | 'wide';
        defensiveLine: 'low' | 'mid' | 'high';
        matchAttitude?: MatchAttitudeValue;
        teamTactic?: TeamTacticCodeValue | null;
        freeKickTakerId?: number | null;
        penaltyTakerId?: number | null;
        substitutions: Array<{ minute: number; out: number; in: number; condition?: string }> | null;
        instructions: {
          moves?: Array<{ minute: number; player: number; position: string; condition?: string }>;
          tacticChanges?: Array<{
            minute: number;
            defensiveLine?: string;
            pitchWidth?: string;
            condition?: string;
          }>;
        } | null;
        presetId: number | null;
      }
    | null,
): HydratePayload {
  if (!tactics) {
    return {
      lineup: {},
      pitchWidth: 'balanced',
      defensiveLine: 'mid',
      matchAttitude: 'normal',
      teamTactic: null,
      freeKickTakerId: null,
      penaltyTakerId: null,
      substitutions: null,
      instructions: null,
      presetId: null,
    };
  }
  // Flatten normalized pitch + bench into the single slot→playerId map
  // expected by the reducer's HYDRATE action.
  const { pitch, bench } = normalizeLineup(tactics.lineup);
  const lineup: Record<string, number> = { ...pitch, ...bench };

  // Normalize move instructions (legacy short position codes → canonical).
  // Drop unrecognised slots so the validator doesn't see them; emit `null`
  // when nothing survives (rather than `{ moves: [] }`) so the editor starts
  // from a clean state.
  const rawMoves = tactics.instructions?.moves ?? [];
  const moves: Array<{ minute: number; player: number; position: string; condition?: string }> = [];
  for (const m of rawMoves) {
    const slot = toPositionKey(m.position);
    if (slot) {
      const entry: { minute: number; player: number; position: string; condition?: string } = {
        minute: m.minute,
        player: m.player,
        position: slot,
      };
      if (m.condition) entry.condition = m.condition;
      moves.push(entry);
    }
  }
  const tacticChanges = normalizeTacticChanges(tactics.instructions?.tacticChanges);
  const instructions =
    moves.length > 0 || tacticChanges.length > 0
      ? {
          ...(moves.length > 0 ? { moves } : {}),
          ...(tacticChanges.length > 0 ? { tacticChanges } : {}),
        }
      : null;

  // Pass through substitutions verbatim (they already use backend keys),
  // including the optional condition field.
  const substitutions = tactics.substitutions;

  return {
    lineup,
    pitchWidth: tactics.pitchWidth,
    defensiveLine: tactics.defensiveLine,
    matchAttitude: tactics.matchAttitude ?? 'normal',
    teamTactic: tactics.teamTactic ?? null,
    freeKickTakerId: tactics.freeKickTakerId ?? null,
    penaltyTakerId: tactics.penaltyTakerId ?? null,
    substitutions,
    instructions,
    presetId: tactics.presetId,
  };
}

export function hydratePreset(preset: {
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
      defensiveLine?: string;
      pitchWidth?: string;
      condition?: string;
    }>;
  } | null;
}): PresetPayload {
  // Normalize preset lineups too — old presets saved with short codes
  // would otherwise re-introduce invalidSlot errors when re-applied.
  const { pitch, bench } = normalizeLineup(preset.lineup);
  const lineup: Record<string, number> = { ...pitch, ...bench };

  const rawMoves = preset.instructions?.moves ?? [];
  const moves: Array<{ minute: number; player: number; position: string; condition?: string }> = [];
  for (const m of rawMoves) {
    const slot = toPositionKey(m.position);
    if (slot) {
      const entry: { minute: number; player: number; position: string; condition?: string } = {
        minute: m.minute,
        player: m.player,
        position: slot,
      };
      if (m.condition) entry.condition = m.condition;
      moves.push(entry);
    }
  }
  const tacticChanges = normalizeTacticChanges(preset.instructions?.tacticChanges);
  const instructions =
    moves.length > 0 || tacticChanges.length > 0
      ? {
          ...(moves.length > 0 ? { moves } : {}),
          ...(tacticChanges.length > 0 ? { tacticChanges } : {}),
        }
      : null;

  return {
    id: preset.id,
    name: preset.name,
    isDefault: preset.isDefault,
    formation: preset.formation,
    lineup,
    teamTactic: preset.teamTactic ?? null,
    freeKickTakerId: preset.freeKickTakerId ?? null,
    penaltyTakerId: preset.penaltyTakerId ?? null,
    substitutions: preset.substitutions,
    instructions,
  };
}

// ============================================================================
// Re-exports
// ============================================================================

export type { PositionKey };

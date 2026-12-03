/**
 * types.ts — single source of truth for the tactics editor.
 *
 * Contains:
 *  - All 24 valid position keys (18 pitch + 6 bench)
 *  - Position metadata (zone, label, pitch coordinates)
 *  - Formation templates (UI helpers only — backend computes the real formation string)
 *  - Match status enum (mirrors backend `MatchStatus`)
 *  - Shared types for `TacticsDraft`, `TacticalEvent`, etc.
 *
 * IMPORTANT: This file must NOT import anything from React or the app —
 * it is consumed by both the reducer and the pure validator.
 */

// ============================================================================
// Position Keys
// ============================================================================

/** All 24 valid positions in a team lineup (18 pitch + 6 bench). */
export type PositionKey =
  // Pitch (18)
  | 'GK'
  | 'CBL'
  | 'CB'
  | 'CBR'
  | 'LB'
  | 'RB'
  | 'LWB'
  | 'RWB'
  | 'DMFL'
  | 'DMF'
  | 'DMFR'
  | 'CML'
  | 'CM'
  | 'CMR'
  | 'CAML'
  | 'CAM'
  | 'CAMR'
  | 'LM'
  | 'RM'
  | 'LW'
  | 'RW'
  | 'CFL'
  | 'CF'
  | 'CFR'
  // Bench (6)
  | 'BENCH_GK'
  | 'BENCH_CB'
  | 'BENCH_FB'
  | 'BENCH_W'
  | 'BENCH_CM'
  | 'BENCH_FW';

export type PitchSlot = Exclude<PositionKey, `BENCH_${string}`>;
export type BenchSlot = Extract<PositionKey, `BENCH_${string}`>;

/** All 18 pitch slots in canonical order. */
export const PITCH_SLOTS: readonly PitchSlot[] = [
  'GK',
  'LB',
  'CBL',
  'CB',
  'CBR',
  'RB',
  'LWB',
  'RWB',
  'DMFL',
  'DMF',
  'DMFR',
  'CML',
  'CM',
  'CMR',
  'CAML',
  'CAM',
  'CAMR',
  'LM',
  'RM',
  'LW',
  'RW',
  'CFL',
  'CF',
  'CFR',
] as const;

/** All 6 bench slots in canonical order. */
export const BENCH_SLOTS: readonly BenchSlot[] = [
  'BENCH_GK',
  'BENCH_CB',
  'BENCH_FB',
  'BENCH_W',
  'BENCH_CM',
  'BENCH_FW',
] as const;

export const ALL_POSITION_KEYS: readonly PositionKey[] = [...PITCH_SLOTS, ...BENCH_SLOTS];

/** Quick set lookup. */
export const PITCH_SLOT_SET: ReadonlySet<PitchSlot> = new Set(PITCH_SLOTS);
export const BENCH_SLOT_SET: ReadonlySet<BenchSlot> = new Set(BENCH_SLOTS);
export const ALL_POSITION_KEY_SET: ReadonlySet<PositionKey> = new Set(ALL_POSITION_KEYS);

/** Type guards. */
export function isPitchSlot(key: string): key is PitchSlot {
  return PITCH_SLOT_SET.has(key as PitchSlot);
}

export function isBenchSlot(key: string): key is BenchSlot {
  return BENCH_SLOT_SET.has(key as BenchSlot);
}

// ============================================================================
// Pitch Coordinates (0-100 relative, attacking direction = top → bottom)
// ============================================================================

/**
 * Pitch coordinates for all 18 pitch slots in default 4-3-3-ish spread.
 * The container's SVG is stretched onto the pitch area with
 * `preserveAspectRatio="none"` (its own viewBox is 75 x 100 so the box matches
 * the container and its circles stay round), so these values are read as
 * percentages of the rendered pitch area, not as SVG user units.
 *
 * Layout convention:
 *   y = 0 → opponent goal (top)
 *   y = 100 → our goal (bottom)
 *   x = 0 → left touchline, x = 100 → right touchline
 */
export const PITCH_COORDS: Readonly<Record<PitchSlot, { x: number; y: number }>> = {
  // GK at the bottom
  GK: { x: 50, y: 92 },
  // Back four / five (defenders)
  LB: { x: 12, y: 76 },
  CBL: { x: 32, y: 78 },
  CB: { x: 50, y: 80 },
  CBR: { x: 68, y: 78 },
  RB: { x: 88, y: 76 },
  // Wing-backs (5-defender formations)
  LWB: { x: 8, y: 68 },
  RWB: { x: 92, y: 68 },
  // Defensive midfield
  DMFL: { x: 32, y: 62 },
  DMF: { x: 50, y: 63 },
  DMFR: { x: 68, y: 62 },
  // Central midfield
  CML: { x: 32, y: 50 },
  CM: { x: 50, y: 49 },
  CMR: { x: 68, y: 50 },
  // Attacking midfield
  CAML: { x: 32, y: 36 },
  CAM: { x: 50, y: 35 },
  CAMR: { x: 68, y: 36 },
  // Wide midfield
  LM: { x: 10, y: 49 },
  RM: { x: 90, y: 49 },
  // Forwards
  LW: { x: 14, y: 25 },
  RW: { x: 86, y: 25 },
  CFL: { x: 35, y: 22 },
  CF: { x: 50, y: 20 },
  CFR: { x: 65, y: 22 },
};

// ============================================================================
// Zone Classification
// ============================================================================

export type PositionZone = 'goalkeeper' | 'defense' | 'midfield' | 'attack' | 'bench';

export const PITCH_ZONE: Readonly<Record<PitchSlot, Exclude<PositionZone, 'bench'>>> = {
  GK: 'goalkeeper',
  LB: 'defense',
  CBL: 'defense',
  CB: 'defense',
  CBR: 'defense',
  RB: 'defense',
  LWB: 'defense',
  RWB: 'defense',
  DMFL: 'midfield',
  DMF: 'midfield',
  DMFR: 'midfield',
  CML: 'midfield',
  CM: 'midfield',
  CMR: 'midfield',
  CAML: 'midfield',
  CAM: 'midfield',
  CAMR: 'midfield',
  LM: 'midfield',
  RM: 'midfield',
  LW: 'attack',
  RW: 'attack',
  CFL: 'attack',
  CF: 'attack',
  CFR: 'attack',
};

// ============================================================================
// Position Defs (metadata table)
// ============================================================================

export interface PositionDef {
  readonly key: PositionKey;
  readonly zone: PositionZone;
  readonly isPitch: boolean;
  /** i18n key under `tactics.position.*` for the localized label. */
  readonly labelKey: string;
}

export const POSITION_DEFS: Readonly<Record<PositionKey, PositionDef>> = {
  GK: { key: 'GK', zone: 'goalkeeper', isPitch: true, labelKey: 'tactics.position.GK' },
  CBL: { key: 'CBL', zone: 'defense', isPitch: true, labelKey: 'tactics.position.CBL' },
  CB: { key: 'CB', zone: 'defense', isPitch: true, labelKey: 'tactics.position.CBL' },
  CBR: { key: 'CBR', zone: 'defense', isPitch: true, labelKey: 'tactics.position.CBL' },
  LB: { key: 'LB', zone: 'defense', isPitch: true, labelKey: 'tactics.position.LB' },
  RB: { key: 'RB', zone: 'defense', isPitch: true, labelKey: 'tactics.position.RB' },
  LWB: { key: 'LWB', zone: 'defense', isPitch: true, labelKey: 'tactics.position.LWB' },
  RWB: { key: 'RWB', zone: 'defense', isPitch: true, labelKey: 'tactics.position.RWB' },
  DMFL: { key: 'DMFL', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.DMFL' },
  DMF: { key: 'DMF', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.DMFL' },
  DMFR: { key: 'DMFR', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.DMFL' },
  CML: { key: 'CML', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.CML' },
  CM: { key: 'CM', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.CML' },
  CMR: { key: 'CMR', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.CML' },
  CAML: { key: 'CAML', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.CAML' },
  CAM: { key: 'CAM', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.CAML' },
  CAMR: { key: 'CAMR', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.CAML' },
  LM: { key: 'LM', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.LM' },
  RM: { key: 'RM', zone: 'midfield', isPitch: true, labelKey: 'tactics.position.RM' },
  LW: { key: 'LW', zone: 'attack', isPitch: true, labelKey: 'tactics.position.LW' },
  RW: { key: 'RW', zone: 'attack', isPitch: true, labelKey: 'tactics.position.RW' },
  CFL: { key: 'CFL', zone: 'attack', isPitch: true, labelKey: 'tactics.position.CFL' },
  CF: { key: 'CF', zone: 'attack', isPitch: true, labelKey: 'tactics.position.CF' },
  CFR: { key: 'CFR', zone: 'attack', isPitch: true, labelKey: 'tactics.position.CFR' },
  BENCH_GK: { key: 'BENCH_GK', zone: 'bench', isPitch: false, labelKey: 'tactics.position.BENCH_GK' },
  BENCH_CB: { key: 'BENCH_CB', zone: 'bench', isPitch: false, labelKey: 'tactics.position.BENCH_CB' },
  BENCH_FB: { key: 'BENCH_FB', zone: 'bench', isPitch: false, labelKey: 'tactics.position.BENCH_FB' },
  BENCH_W: { key: 'BENCH_W', zone: 'bench', isPitch: false, labelKey: 'tactics.position.BENCH_W' },
  BENCH_CM: { key: 'BENCH_CM', zone: 'bench', isPitch: false, labelKey: 'tactics.position.BENCH_CM' },
  BENCH_FW: { key: 'BENCH_FW', zone: 'bench', isPitch: false, labelKey: 'tactics.position.BENCH_FW' },
};

// ============================================================================
// Formation Templates
// ============================================================================

/**
 * Canonical formation string → ordered pitch slot list. Used to:
 *  1. Render the formation picker UI
 *  2. Apply a formation (clear existing lineup, fill these slots)
 *
 * The backend computes the formation string from the actual lineup, so this
 * is purely a UI affordance. Counts must match backend expectations
 * (defenders - midfielders - attackers).
 */
export const FORMATION_TEMPLATES = {
  '4-4-2': ['GK', 'LB', 'CBL', 'CB', 'RB', 'LM', 'CML', 'CM', 'RM', 'CFL', 'CFR'],
  '4-3-3': ['GK', 'LB', 'CBL', 'CB', 'RB', 'CML', 'CM', 'CMR', 'LW', 'CF', 'RW'],
  '4-2-3-1': ['GK', 'LB', 'CBL', 'CB', 'RB', 'DMFL', 'DMF', 'CAML', 'CAM', 'CAMR', 'CF'],
  '4-1-4-1': ['GK', 'LB', 'CBL', 'CB', 'RB', 'DMFL', 'LM', 'CML', 'CM', 'RM', 'CF'],
  '4-3-2-1': ['GK', 'LB', 'CBL', 'CB', 'RB', 'CML', 'CM', 'CMR', 'CAML', 'CAM', 'CF'],
  '3-5-2': ['GK', 'CBL', 'CB', 'CBR', 'LWB', 'CML', 'CM', 'CMR', 'RWB', 'CFL', 'CFR'],
  '3-4-3': ['GK', 'CBL', 'CB', 'CBR', 'LM', 'CML', 'CM', 'RM', 'LW', 'CF', 'RW'],
  '3-4-2-1': ['GK', 'CBL', 'CB', 'CBR', 'LM', 'CML', 'CM', 'RM', 'CAML', 'CAM', 'CF'],
  '5-3-2': ['GK', 'LWB', 'CBL', 'CB', 'CBR', 'RWB', 'CML', 'CM', 'CMR', 'CFL', 'CFR'],
  '5-4-1': ['GK', 'LWB', 'CBL', 'CB', 'CBR', 'RWB', 'LM', 'CML', 'CM', 'RM', 'CF'],
} as const satisfies Record<string, readonly PitchSlot[]>;

export type FormationKey = keyof typeof FORMATION_TEMPLATES;

export const FORMATION_KEYS: readonly FormationKey[] = Object.keys(FORMATION_TEMPLATES) as FormationKey[];

// ============================================================================
// Match Status (mirrors libs/database `MatchStatus` enum)
// ============================================================================

export type MatchStatus =
  | 'scheduled'
  | 'tactics_locked'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

// ============================================================================
// Tactical Dimensions
// ============================================================================

// Tempo（比赛节奏）2026-10-18 整体删除：它不在产品计划里，引擎侧也不再读取。
// 现在只剩宽度和防线两个维度，外加球队战术（teamTactic）。

export type PitchWidthValue = 'narrow' | 'balanced' | 'wide';
export type DefensiveLineValue = 'low' | 'mid' | 'high';
export type MatchAttitudeValue = 'relaxed' | 'normal' | 'all_out';

export const PITCH_WIDTH_VALUES: readonly PitchWidthValue[] = ['narrow', 'balanced', 'wide'];
export const DEFENSIVE_LINE_VALUES: readonly DefensiveLineValue[] = ['low', 'mid', 'high'];
export const MATCH_ATTITUDE_VALUES: readonly MatchAttitudeValue[] = ['relaxed', 'normal', 'all_out'];

// ============================================================================
// Tactical Events (substitutions + position moves)
// ============================================================================

/**
 * Trigger condition for a tactical event. Determines whether the
 * sub / move fires at the scheduled minute:
 *   - `always`        — fire unconditionally
 *   - `leading`       — only when the team is ahead
 *   - `trailing`      — only when the team is behind
 *   - `tied`          — only when the score is level
 *   - `notLeading`    — only when NOT ahead (trailing or tied)
 *   - `notTrailing`   — only when NOT behind (leading or tied)
 *
 * Stored as a snake_case string in the API payload; the simulator /
 * backend resolve it at runtime.
 */
export type EventCondition =
  | 'always'
  | 'leading'
  | 'trailing'
  | 'tied'
  | 'notLeading'
  | 'notTrailing';

export const EVENT_CONDITIONS: readonly EventCondition[] = [
  'always',
  'leading',
  'trailing',
  'tied',
  'notLeading',
  'notTrailing',
] as const;

export interface SubstitutionEvent {
  readonly kind: 'sub';
  /**
   * Stable client-side identity, assigned by the reducer. It is NOT sent to
   * the API (`serializeTactics` picks fields explicitly) and is not part of
   * the match payload; it exists so React can key a row by identity instead of
   * by list position. Without it, deleting the second of three rows makes
   * React reuse the third row's DOM for the old second one, which both breaks
   * the exit animation and can leave a focused input bound to a different
   * player.
   */
  readonly id?: string;
  readonly minute: number;
  readonly outId: number;
  readonly inId: number;
  readonly condition?: EventCondition;
}

export interface MoveEvent {
  readonly kind: 'move';
  readonly id?: string;
  readonly minute: number;
  readonly playerId: number;
  readonly toSlot: PositionKey;
  readonly condition?: EventCondition;
}

export interface TacticChangeEvent {
  readonly kind: 'tactic';
  readonly id?: string;
  readonly minute: number;
  readonly defensiveLine?: DefensiveLineValue;
  readonly pitchWidth?: PitchWidthValue;
  readonly condition?: EventCondition;
}

export type TacticalEvent = SubstitutionEvent | MoveEvent | TacticChangeEvent;

/**
 * Maximum number of **voluntary** substitutions a manager may queue for a
 * single match.
 *
 * Hand-mirrored from `GAME_SETTINGS.MATCH_MAX_SUBSTITUTIONS` in
 * `libs/database/src/constants/game.constants.ts` — `web/` deliberately does
 * not depend on `@goalxi/database`, so the two are kept in sync manually (same
 * convention as `lib/fan-constants.ts`). Three places enforce it and must
 * agree: this editor, `SubmitTacticsReqDto` (@ArrayMaxSize → 422) and
 * `MatchEngine.applyInstructionsForTeam` (engine-side backstop for tactics
 * rows stored before the limit existed).
 *
 * Injury replacements are made by the engine and do NOT count against this.
 */
export const MAX_VOLUNTARY_SUBSTITUTIONS = 3;

/**
 * Maximum number of queued position moves.
 *
 * Hand-mirrored from `MAX_POSITION_MOVES` in
 * `api/src/api/match/dto/move-instruction.dto.ts` (same manual-sync convention
 * as `MAX_VOLUNTARY_SUBSTITUTIONS`). Unlike substitutions this is not a game
 * rule — moves are free and unlimited in fiction. The cap exists because the
 * engine scans the instruction list at every unlock point, and 24 is already
 * twice the number of pitch slots, far beyond any real plan.
 *
 * Without this rule the only feedback would be a 422 from the API after the
 * whole form was sent, which is exactly the bug the substitution cap was added
 * to prevent.
 */
export const MAX_POSITION_MOVES = 24;

/**
 * Maximum number of queued in-match tactical dimension changes
 * (defensive line / pitch width). Hand-mirrored from `MAX_TACTIC_CHANGES`
 * in `api/src/api/match/dto/move-instruction.dto.ts`.
 */
export const MAX_TACTIC_CHANGES = 10;

// ============================================================================
// Draft State
// ============================================================================

export type LineupMap = Partial<Record<PitchSlot, number | null>>;
export type BenchMap = Partial<Record<BenchSlot, number | null>>;

/**
 * The five team tactics. The canonical declaration lives in `@/lib/api`
 * alongside the rest of the wire types; this is a re-export so component
 * code can keep importing from `./types`.
 */
import type { TeamTacticCodeValue } from '@/lib/api';
export type { TeamTacticCodeValue, PositionFamilyCode } from '@/lib/api';
export { TEAM_TACTIC_CODES } from '@/lib/api';

export interface TacticsDraft {
  lineup: LineupMap;
  bench: BenchMap;
  events: TacticalEvent[];
  pitchWidth: PitchWidthValue;
  defensiveLine: DefensiveLineValue;
  matchAttitude: MatchAttitudeValue;
  /**
   * `null` means "no team tactic", which is a real choice and not a missing
   * value: the engine treats it as all-neutral. Every pre-existing match row
   * is NULL, so the UI must render it as 不选战术 rather than blank.
   */
  teamTactic: TeamTacticCodeValue | null;
  /** Optional designated free-kick / corner taker; `null` = auto-best on pitch. */
  freeKickTakerId: number | null;
  /** Optional designated penalty taker; `null` = auto-best on pitch. */
  penaltyTakerId: number | null;
  activePresetId: number | null;
  isDirty: boolean;
}

// ============================================================================
// Lock State
// ============================================================================

export interface LockState {
  /** True when the match has started or is within 30 min of kickoff. */
  isLocked: boolean;
  /** Seconds remaining until lock (or kickoff, whichever is sooner). */
  countdownSeconds: number;
  matchStatus: MatchStatus;
}

// ============================================================================
// Editor State
// ============================================================================

import type { ValidationError, ValidationResult } from './lineup-validator';

export interface EditorState {
  draft: TacticsDraft;
  lock: LockState;
  validation: ValidationResult;
  submit: { isSubmitting: boolean; error: string | null };
}

// ============================================================================
// Defaults & helpers
// ============================================================================

/** A blank draft — useful for initial state, hydration, and presets. */
export function createEmptyDraft(): TacticsDraft {
  return {
    lineup: {},
    bench: {},
    events: [],
    pitchWidth: 'balanced',
    defensiveLine: 'mid',
    matchAttitude: 'normal',
    teamTactic: null,
    freeKickTakerId: null,
    penaltyTakerId: null,
    activePresetId: null,
    isDirty: false,
  };
}

/** Sorted array of events by minute ascending. */
export function sortEventsByMinute(events: TacticalEvent[]): TacticalEvent[] {
  return [...events].sort((a, b) => a.minute - b.minute);
}

/** IDs currently assigned to either pitch or bench. Bench duplicates of pitch are
 *  allowed by the backend, but we surface them as a single set. */
export function collectAssignedPlayerIds(draft: TacticsDraft): Set<number> {
  const ids = new Set<number>();
  for (const id of Object.values(draft.lineup)) {
    if (id) ids.add(id);
  }
  for (const id of Object.values(draft.bench)) {
    if (id) ids.add(id);
  }
  return ids;
}

// ============================================================================
// Lock-window constants
// ============================================================================

/** Backend locks tactics submission 30 minutes before `scheduledAt`. */
export const LOCK_THRESHOLD_MINUTES = 30;

/** UI switches to amber warning state below this threshold. */
export const LOCK_WARNING_MINUTES = 5;

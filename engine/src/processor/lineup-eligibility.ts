import { SimulationPlayer } from '@goalxi/database';
import {
  TacticalInstruction,
  TacticalPlayer,
} from '../engine/types/simulation.types';

export type UnavailabilityReason =
  | 'missing_or_released'
  | 'transferred_away'
  | 'left_academy'
  | 'severe_injury'
  | 'injured'
  | 'suspended';

export interface SeniorEligibilityRow {
  id: number;
  teamId?: number | null;
  injuryState?: 'severe' | 'minor' | null;
  suspendedMatches?: number;
}

export interface YouthEligibilityRow {
  id: number;
  academyId?: number | null;
  injuryWeeks?: number;
  injuryState?: 'severe' | 'minor' | null;
}

export interface ResolveMatchLineupInput {
  expectedTeamId: number;
  isYouthMatch: boolean;
  isCompetitiveSenior: boolean;
  lineup: Record<string, number> | null | undefined;
  starterIds: number[];
  benchEntries: Array<{ slot: string; id: number }>;
  subIds: number[];
  instructions: TacticalInstruction[];
  playersById: ReadonlyMap<number, SeniorEligibilityRow>;
  youthEntityById: ReadonlyMap<number, YouthEligibilityRow>;
  simPlayerById: ReadonlyMap<number, SimulationPlayer>;
  isGkById: ReadonlyMap<number, boolean>;
  slotKeyFor: (
    lineup: Record<string, number> | null | undefined,
    pid: number,
  ) => string;
  normalizePositionKey: (slotKey: string) => string;
  onExclude?: (
    pid: number,
    slotKey: string,
    reason: UnavailabilityReason,
  ) => void;
}

export interface ResolveMatchLineupResult {
  starters: TacticalPlayer[];
  promotedBenchIds: Set<number>;
  excludedStarterIds: Set<number>;
  eligibleInstructions: TacticalInstruction[];
  eligibleSubIds: number[];
}

const SLOT_TO_BENCH_SLOT: Readonly<Record<string, string>> = {
  GK: 'BENCH_GK',
  CB: 'BENCH_CB',
  CBL: 'BENCH_CB',
  CBR: 'BENCH_CB',
  LB: 'BENCH_WB',
  RB: 'BENCH_WB',
  LWB: 'BENCH_WB',
  RWB: 'BENCH_WB',
  DM: 'BENCH_CM',
  DML: 'BENCH_CM',
  DMR: 'BENCH_CM',
  CM: 'BENCH_CM',
  CML: 'BENCH_CM',
  CMR: 'BENCH_CM',
  AM: 'BENCH_CM',
  AML: 'BENCH_CM',
  AMR: 'BENCH_CM',
  CAM: 'BENCH_CM',
  LM: 'BENCH_W',
  RM: 'BENCH_W',
  LW: 'BENCH_W',
  RW: 'BENCH_W',
  CF: 'BENCH_CF',
  CFL: 'BENCH_CF',
  CFR: 'BENCH_CF',
  ST: 'BENCH_CF',
};

/**
 * Determine whether `pid` is ineligible to play for `expectedTeamId` in this
 * match. Returns `null` when eligible, or the specific reason when excluded:
 *
 * - `missing_or_released`: player row absent / soft-deleted
 * - `transferred_away`: senior player's `teamId` is `null` or belongs to another club
 * - `left_academy`: youth player's `academyId` is `null` (promoted or released)
 * - `severe_injury`: senior player has `injuryState === 'severe'` (`minor` may still play at 95%)
 * - `injured`: youth player has `injuryWeeks > 0` or `injuryState === 'severe'`
 * - `suspended`: official senior match and `suspendedMatches > 0`
 */
export function getPlayerUnavailabilityReason(
  pid: number,
  ctx: Pick<
    ResolveMatchLineupInput,
    | 'expectedTeamId'
    | 'isYouthMatch'
    | 'isCompetitiveSenior'
    | 'playersById'
    | 'youthEntityById'
    | 'simPlayerById'
  >,
): UnavailabilityReason | null {
  if (!ctx.simPlayerById.has(pid)) {
    return 'missing_or_released';
  }

  if (ctx.isYouthMatch) {
    // System sparring players use synthetic negative IDs and are always fit.
    if (pid < 0) return null;
    const yp = ctx.youthEntityById.get(pid);
    if (!yp) return 'missing_or_released';
    if (yp.academyId === null) return 'left_academy';
    if ((yp.injuryWeeks ?? 0) > 0 || yp.injuryState === 'severe') {
      return 'injured';
    }
    return null;
  }

  const player = ctx.playersById.get(pid);
  if (!player) return 'missing_or_released';
  if (player.teamId !== undefined && player.teamId !== ctx.expectedTeamId) {
    return 'transferred_away';
  }
  if (player.injuryState === 'severe') {
    return 'severe_injury';
  }
  if (ctx.isCompetitiveSenior && (player.suspendedMatches ?? 0) > 0) {
    return 'suspended';
  }
  return null;
}

/**
 * Resolve one side's eligible starting XI, bench auto-promotions, filtered
 * tactical instructions, and eligible substitute pool before kickoff.
 *
 * Any starter who is unavailable (released, transferred away, severely injured,
 * or suspended) is replaced by an eligible bench player of matching role
 * (GK vs outfield, preferring the matching position-family bench slot first).
 */
export function resolveMatchLineup(
  input: ResolveMatchLineupInput,
): ResolveMatchLineupResult {
  const reasonOf = (pid: number) => getPlayerUnavailabilityReason(pid, input);

  const usedIds = new Set<number>();
  for (const pid of input.starterIds) {
    if (reasonOf(pid) === null) {
      usedIds.add(pid);
    }
  }

  const promotedBenchIds = new Set<number>();
  const excludedStarterIds = new Set<number>();
  const starters: TacticalPlayer[] = [];

  for (const pid of input.starterIds) {
    const slotKey = input.slotKeyFor(input.lineup, pid);
    const reason = reasonOf(pid);

    if (reason === null) {
      starters.push({
        player: input.simPlayerById.get(pid)!,
        positionKey: input.normalizePositionKey(slotKey),
        lineupSlotKey: slotKey,
      });
      continue;
    }

    excludedStarterIds.add(pid);
    input.onExclude?.(pid, slotKey, reason);

    const needGk = slotKey === 'GK';
    const preferredBenchSlot = SLOT_TO_BENCH_SLOT[slotKey.toUpperCase()];
    const eligibleBench = input.benchEntries.filter((b) => {
      if (usedIds.has(b.id)) return false;
      if (reasonOf(b.id) !== null) return false;
      const isBenchGk =
        b.slot === 'BENCH_GK' || Boolean(input.isGkById.get(b.id));
      return needGk ? isBenchGk : !isBenchGk;
    });

    const replacement =
      (preferredBenchSlot
        ? eligibleBench.find((b) => b.slot === preferredBenchSlot)
        : undefined) ?? eligibleBench[0];

    if (replacement) {
      usedIds.add(replacement.id);
      promotedBenchIds.add(replacement.id);
      starters.push({
        player: input.simPlayerById.get(replacement.id)!,
        positionKey: input.normalizePositionKey(slotKey),
        lineupSlotKey: slotKey,
      });
    }
  }

  const eligibleInstructions = input.instructions.filter((inst) => {
    if (inst.type === 'swap') {
      if (inst.playerId != null && excludedStarterIds.has(inst.playerId)) {
        return false;
      }
      if (inst.newPlayerId != null) {
        if (
          reasonOf(inst.newPlayerId) !== null ||
          promotedBenchIds.has(inst.newPlayerId) ||
          usedIds.has(inst.newPlayerId)
        ) {
          return false;
        }
      }
    } else if (inst.type === 'move') {
      if (inst.playerId != null && excludedStarterIds.has(inst.playerId)) {
        return false;
      }
    } else if (inst.type === 'position_swap') {
      if (
        (inst.playerId != null && excludedStarterIds.has(inst.playerId)) ||
        (inst.newPlayerId != null &&
          excludedStarterIds.has(inst.newPlayerId))
      ) {
        return false;
      }
    }
    return true;
  });

  const eligibleSubIds: number[] = [];
  const seenSubs = new Set<number>();
  for (const pid of [...input.subIds, ...input.benchEntries.map((b) => b.id)]) {
    if (seenSubs.has(pid) || usedIds.has(pid)) continue;
    if (reasonOf(pid) !== null) continue;
    seenSubs.add(pid);
    eligibleSubIds.push(pid);
  }

  return {
    starters,
    promotedBenchIds,
    excludedStarterIds,
    eligibleInstructions,
    eligibleSubIds,
  };
}

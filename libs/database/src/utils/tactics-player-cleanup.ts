import { EntityManager } from 'typeorm';
import { MatchEntity, MatchStatus } from '../entities/match.entity';
import { MatchTacticsEntity } from '../entities/match-tactics.entity';
import { TacticsPresetEntity } from '../entities/tactics-preset.entity';

export interface TacticsLikeRecord {
  lineup?: Record<string, string | number> | null;
  lineupV2?: Record<string, number> | null;
  substitutions?: Array<{ minute: number; out: string | number; in: string | number; condition?: string }> | null;
  substitutionsV2?: Array<{ minute: number; out: number; in: number; condition?: string }> | null;
  instructions?: Record<string, any> | null;
  freeKickTakerId?: number | null;
  penaltyTakerId?: number | null;
}

/**
 * Pure helper: strip every reference to `playerId` from a single tactics
 * preset or match-tactics row (lineup, bench slots inside lineup, planned
 * substitutions, position moves, and set-piece takers).
 *
 * Returns `true` iff the record was mutated.
 */
export function stripPlayerFromTacticsRecord(
  record: TacticsLikeRecord,
  playerId: number,
): boolean {
  let changed = false;
  const playerIdStr = String(playerId);

  if (record.lineupV2 && typeof record.lineupV2 === 'object') {
    const nextLineup: Record<string, number> = {};
    let lineupChanged = false;
    for (const [slot, pid] of Object.entries(record.lineupV2)) {
      if (Number(pid) === playerId) {
        lineupChanged = true;
      } else {
        nextLineup[slot] = pid;
      }
    }
    if (lineupChanged) {
      record.lineupV2 = nextLineup;
      changed = true;
    }
  }

  if (record.lineup && typeof record.lineup === 'object') {
    const nextLegacy: Record<string, string | number> = {};
    let legacyChanged = false;
    for (const [slot, pid] of Object.entries(record.lineup)) {
      if (String(pid) === playerIdStr) {
        legacyChanged = true;
      } else {
        nextLegacy[slot] = pid;
      }
    }
    if (legacyChanged) {
      record.lineup = nextLegacy;
      changed = true;
    }
  }

  if (Array.isArray(record.substitutionsV2) && record.substitutionsV2.length > 0) {
    const nextSubs = record.substitutionsV2.filter(
      (s) => Number(s.out) !== playerId && Number(s.in) !== playerId,
    );
    if (nextSubs.length !== record.substitutionsV2.length) {
      record.substitutionsV2 = nextSubs.length > 0 ? nextSubs : undefined;
      changed = true;
    }
  }

  if (Array.isArray(record.substitutions) && record.substitutions.length > 0) {
    const nextLegacySubs = record.substitutions.filter(
      (s) => String(s.out) !== playerIdStr && String(s.in) !== playerIdStr,
    );
    if (nextLegacySubs.length !== record.substitutions.length) {
      record.substitutions = nextLegacySubs.length > 0 ? nextLegacySubs : undefined;
      changed = true;
    }
  }

  if (record.instructions && Array.isArray(record.instructions.moves)) {
    const nextMoves = record.instructions.moves.filter(
      (m: { player?: number | string }) => Number(m?.player) !== playerId,
    );
    if (nextMoves.length !== record.instructions.moves.length) {
      record.instructions = { ...record.instructions, moves: nextMoves };
      changed = true;
    }
  }

  if (record.freeKickTakerId === playerId) {
    record.freeKickTakerId = null;
    changed = true;
  }

  if (record.penaltyTakerId === playerId) {
    record.penaltyTakerId = null;
    changed = true;
  }

  return changed;
}

/**
 * Strip a departed player (released, transferred away, or promoted out of
 * academy) from:
 *  1. Every `tactics_preset` belonging to `teamId` (scoped by `isYouth`).
 *  2. Every unlocked future `match_tactics` (`match.status = 'scheduled'` and
 *     `match.tactics_locked = false`) belonging to `teamId` (scoped by `isYouth`).
 *
 * Locked / completed matches are intentionally untouched so historical match
 * tactics stay frozen.
 */
export async function stripPlayerFromTeamTactics(
  manager: EntityManager,
  teamId: number,
  playerId: number,
  isYouth: boolean,
): Promise<{ presetsUpdated: number; matchesUpdated: number }> {
  let presetsUpdated = 0;
  let matchesUpdated = 0;

  // 1. Clean tactics presets
  const presetRepo =
    typeof manager?.getRepository === 'function'
      ? manager.getRepository(TacticsPresetEntity)
      : null;
  if (presetRepo && typeof presetRepo.find === 'function') {
    const presets = await presetRepo.find({
      where: { teamId, isYouth },
    });
    for (const preset of presets) {
      if (stripPlayerFromTacticsRecord(preset, playerId)) {
        await presetRepo.save(preset);
        presetsUpdated++;
      }
    }
  }

  // 2. Clean unlocked upcoming match tactics
  const matchTacticsRepo =
    typeof manager?.getRepository === 'function'
      ? manager.getRepository(MatchTacticsEntity)
      : null;
  if (
    matchTacticsRepo &&
    typeof matchTacticsRepo.createQueryBuilder === 'function'
  ) {
    const upcomingTactics = await matchTacticsRepo
      .createQueryBuilder('mt')
      .innerJoin(MatchEntity, 'm', 'm.id = mt.matchId')
      .where('mt.teamId = :teamId', { teamId })
      .andWhere('m.status = :status', { status: MatchStatus.SCHEDULED })
      .andWhere('m.tacticsLocked = false')
      .andWhere('m.isYouth = :isYouth', { isYouth })
      .getMany();

    for (const tactics of upcomingTactics) {
      if (stripPlayerFromTacticsRecord(tactics, playerId)) {
        await matchTacticsRepo.save(tactics);
        matchesUpdated++;
      }
    }
  }

  return { presetsUpdated, matchesUpdated };
}

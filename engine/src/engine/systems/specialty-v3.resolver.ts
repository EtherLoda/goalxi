import {
  ActiveCoreSpecialty,
  SpecialtyTier,
  TeamTacticCode,
} from '@goalxi/database';
import { Player } from '../../types/player.types';
import { Team } from '../classes/Team';
import { DuelOptions, duelProbability } from '../duel';
import { Lane, TacticalPlayer } from '../types/simulation.types';
import { DefensiveLine } from '../types/tactics-config';
import { SpecialtyV3Budget } from './specialty-v3.budget';
import {
  RoleGroup,
  getActiveSpecialty,
  getCandidateNegativeRisk,
  getRoleFit,
  getTacticWeightMult,
  getTierNegativeMult,
  getTierTriggerWeight,
  getWeatherPosMult,
  isWideSlot,
  resolveRoleGroup,
  resolveSlotLane,
} from './specialty-v3.config';

export interface CounterfactualDuelResult {
  won: boolean;
  pBase: number;
  pWithSpec: number;
  decisive: boolean;
  flippedToWin: boolean;
  flippedToLoss: boolean;
}

/**
 * Common Random Numbers (CRN) counterfactual duel check (`docs/specialty-v3-design.md` §2.3).
 * Uses a single random draw `u` against both the baseline probability (no specialty)
 * and the specialty-adjusted probability, marking `decisive: true` if and only if
 * the specialty genuinely flipped the duel outcome.
 */
export function resolveWithCounterfactual(
  baseAtt: number,
  baseDef: number,
  boostedAtt: number,
  boostedDef: number,
  profile: DuelOptions,
  rng: () => number = Math.random,
): CounterfactualDuelResult {
  const pBase = duelProbability(baseAtt, baseDef, profile);
  const pWithSpec = duelProbability(boostedAtt, boostedDef, profile);
  const u = rng();
  const won = u < pWithSpec;
  const flippedToWin = pWithSpec > pBase && u >= pBase && u < pWithSpec;
  const flippedToLoss = pWithSpec < pBase && u >= pWithSpec && u < pBase;
  return {
    won,
    pBase,
    pWithSpec,
    decisive: flippedToWin || flippedToLoss,
    flippedToWin,
    flippedToLoss,
  };
}

export interface PickedSpecialtyCandidate {
  team: Team;
  opponent: Team;
  side: 'home' | 'away';
  tacticalPlayer: TacticalPlayer;
  player: Player;
  code: ActiveCoreSpecialty;
  tier: SpecialtyTier;
  roleGroup: RoleGroup;
  isWide: boolean;
  slotLane: Lane | 'any';
}

export interface ProactivePickContext {
  homeTeam: Team;
  awayTeam: Team;
  minute: number;
  homeScore: number;
  awayScore: number;
  weather: string;
  homeTactic?: TeamTacticCode | null;
  awayTactic?: TeamTacticCode | null;
  homeDefLine?: DefensiveLine | null;
  awayDefLine?: DefensiveLine | null;
  budget: SpecialtyV3Budget;
  rng?: () => number;
}

export function pickProactiveCandidate(
  ctx: ProactivePickContext,
): PickedSpecialtyCandidate | null {
  const rng = ctx.rng ?? Math.random;
  const entries: Array<{ candidate: PickedSpecialtyCandidate; weight: number }> =
    [];
  let totalWeight = 0;

  const collectTeam = (
    team: Team,
    opponent: Team,
    side: 'home' | 'away',
    ownTactic?: TeamTacticCode | null,
    oppDefLine?: DefensiveLine | null,
    scoreDiff: number = 0,
  ) => {
    const hasSentOff = team.players.some((p) => p.isSentOff);
    for (const tp of team.players) {
      if (tp.isSentOff) continue;
      const player = tp.player as Player;
      const spec = getActiveSpecialty(player);
      if (!spec) continue;
      if (!ctx.budget.canPlayerTriggerProactive(player.id, ctx.minute)) {
        continue;
      }

      const roleGroup = resolveRoleGroup(tp.positionKey, tp.lineupSlotKey);
      const fit = getRoleFit(spec.code, roleGroup);
      if (fit <= 0) continue;

      // GK WALL and GK COMPOSED shine via Track B CRN overrides rather than
      // initiating open-play attacks proactively.
      if (roleGroup === 'GK' && (spec.code === 'WALL' || spec.code === 'COMPOSED')) {
        continue;
      }

      // COMPOSED outfield triggers proactively only in clutch late moments
      // (75'+ within 1 goal, or playing shorthanded).
      if (spec.code === 'COMPOSED') {
        const isClutch =
          (ctx.minute >= 75 && Math.abs(scoreDiff) <= 1) || hasSentOff;
        if (!isClutch) continue;
      }

      let situationMult = 1.0;
      if (spec.code === 'POACHER') {
        // POACHER also fires via post-shot rebound chain, so keep standalone
        // proactive initiation moderate to prevent over-representation.
        situationMult = 0.45;
      } else if (spec.code === 'PHYSICAL_BEAST' && ctx.minute >= 70) {
        situationMult = 1.8;
      }

      const wide = isWideSlot(tp.positionKey, tp.lineupSlotKey);
      const condMult = Math.max(
        0.35,
        team.getPlayerConditionMultiplier(player),
      );
      const weight =
        getTierTriggerWeight(spec.tier) *
        fit *
        getTacticWeightMult(spec.code, roleGroup, wide, ownTactic, oppDefLine) *
        getWeatherPosMult(spec.code, ctx.weather) *
        condMult *
        situationMult;

      if (weight <= 0) continue;

      entries.push({
        candidate: {
          team,
          opponent,
          side,
          tacticalPlayer: tp,
          player,
          code: spec.code,
          tier: spec.tier,
          roleGroup,
          isWide: wide,
          slotLane: resolveSlotLane(tp.positionKey, tp.lineupSlotKey),
        },
        weight,
      });
      totalWeight += weight;
    }
  };

  collectTeam(
    ctx.homeTeam,
    ctx.awayTeam,
    'home',
    ctx.homeTactic,
    ctx.awayDefLine,
    ctx.homeScore - ctx.awayScore,
  );
  collectTeam(
    ctx.awayTeam,
    ctx.homeTeam,
    'away',
    ctx.awayTactic,
    ctx.homeDefLine,
    ctx.awayScore - ctx.homeScore,
  );

  if (entries.length === 0 || totalWeight <= 0) return null;

  let roll = rng() * totalWeight;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll <= 0) return entry.candidate;
  }
  return entries[entries.length - 1].candidate;
}

export interface NegativePickContext {
  homeTeam: Team;
  awayTeam: Team;
  minute: number;
  homeScore: number;
  awayScore: number;
  weather: string;
  homeTactic?: TeamTacticCode | null;
  awayTactic?: TeamTacticCode | null;
  homeDefLine?: DefensiveLine | null;
  awayDefLine?: DefensiveLine | null;
  budget: SpecialtyV3Budget;
  rng?: () => number;
}

export function pickNegativeCandidate(
  ctx: NegativePickContext,
): PickedSpecialtyCandidate | null {
  const rng = ctx.rng ?? Math.random;
  const entries: Array<{ candidate: PickedSpecialtyCandidate; weight: number }> =
    [];
  let totalWeight = 0;

  const collectTeam = (
    team: Team,
    opponent: Team,
    side: 'home' | 'away',
    ownTactic?: TeamTacticCode | null,
    oppTactic?: TeamTacticCode | null,
    oppDefLine?: DefensiveLine | null,
    scoreDiff: number = 0,
  ) => {
    for (const tp of team.players) {
      if (tp.isSentOff) continue;
      const player = tp.player as Player;
      const spec = getActiveSpecialty(player);
      if (!spec) continue;
      if (!ctx.budget.canPlayerTriggerNegative(player.id)) continue;

      const roleGroup = resolveRoleGroup(tp.positionKey, tp.lineupSlotKey);
      const fit = getRoleFit(spec.code, roleGroup);
      if (fit <= 0) continue;

      const energy = team.getPlayerEnergy(player.id) ?? player.currentStamina ?? 3;
      const startStamina = Math.max(1, player.currentStamina || 3);
      const fitnessFactor = Math.min(1.0, Math.max(0.2, energy / startStamina));

      const risk = getCandidateNegativeRisk(
        spec.code,
        roleGroup,
        ctx.weather,
        fitnessFactor,
        ownTactic,
        oppTactic,
        oppDefLine,
        scoreDiff,
      );
      if (risk <= 0) continue;

      const weight = getTierNegativeMult(spec.tier) * risk;
      entries.push({
        candidate: {
          team,
          opponent,
          side,
          tacticalPlayer: tp,
          player,
          code: spec.code,
          tier: spec.tier,
          roleGroup,
          isWide: isWideSlot(tp.positionKey, tp.lineupSlotKey),
          slotLane: resolveSlotLane(tp.positionKey, tp.lineupSlotKey),
        },
        weight,
      });
      totalWeight += weight;
    }
  };

  collectTeam(
    ctx.homeTeam,
    ctx.awayTeam,
    'home',
    ctx.homeTactic,
    ctx.awayTactic,
    ctx.awayDefLine,
    ctx.homeScore - ctx.awayScore,
  );
  collectTeam(
    ctx.awayTeam,
    ctx.homeTeam,
    'away',
    ctx.awayTactic,
    ctx.homeTactic,
    ctx.homeDefLine,
    ctx.awayScore - ctx.homeScore,
  );

  if (entries.length === 0 || totalWeight <= 0) return null;

  let roll = rng() * totalWeight;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll <= 0) return entry.candidate;
  }
  return entries[entries.length - 1].candidate;
}

export interface SpecialistMatch {
  tacticalPlayer: TacticalPlayer;
  player: Player;
  code: ActiveCoreSpecialty;
  tier: SpecialtyTier;
  roleGroup: RoleGroup;
}

/**
 * Find the strongest opposing specialist matching any of `targetCodes`
 * (preferring GK when `allowGk` matches, otherwise preferring mirrored lane
 * and higher tier).
 */
export function findCounterSpecialist(
  team: Team,
  targetCodes: readonly ActiveCoreSpecialty[],
  preferredLane?: Lane,
  allowGk: boolean = false,
): SpecialistMatch | null {
  const codeSet = new Set<string>(targetCodes);
  let best: { match: SpecialistMatch; score: number } | null = null;

  for (const tp of team.players) {
    if (tp.isSentOff) continue;
    const player = tp.player as Player;
    const spec = getActiveSpecialty(player);
    if (!spec || !codeSet.has(spec.code)) continue;

    const roleGroup = resolveRoleGroup(tp.positionKey, tp.lineupSlotKey);
    if (roleGroup === 'GK' && !allowGk) continue;
    if (getRoleFit(spec.code, roleGroup) <= 0) continue;

    let score = getTierTriggerWeight(spec.tier) * 10;
    if (roleGroup === 'GK' && allowGk) score += 8;
    else if (roleGroup === 'DEF') score += 5;
    else if (roleGroup === 'MID') score += 3;

    if (preferredLane) {
      const slotLane = resolveSlotLane(tp.positionKey, tp.lineupSlotKey);
      if (slotLane === preferredLane) score += 4;
    }

    if (!best || score > best.score) {
      best = {
        match: {
          tacticalPlayer: tp,
          player,
          code: spec.code,
          tier: spec.tier,
          roleGroup,
        },
        score,
      };
    }
  }

  return best ? best.match : null;
}

/**
 * Find an attacking teammate (excluding `excludePlayerId`) for a dual-specialty combo.
 */
export function findComboPartner(
  team: Team,
  excludePlayerId: number,
  targetCodes: readonly ActiveCoreSpecialty[],
): SpecialistMatch | null {
  const codeSet = new Set<string>(targetCodes);
  let best: { match: SpecialistMatch; score: number } | null = null;

  for (const tp of team.players) {
    if (tp.isSentOff) continue;
    const player = tp.player as Player;
    if (player.id === excludePlayerId) continue;
    const spec = getActiveSpecialty(player);
    if (!spec || !codeSet.has(spec.code)) continue;

    const roleGroup = resolveRoleGroup(tp.positionKey, tp.lineupSlotKey);
    if (roleGroup === 'GK') continue;
    const fit = getRoleFit(spec.code, roleGroup);
    if (fit <= 0) continue;

    const score =
      getTierTriggerWeight(spec.tier) * 10 +
      (roleGroup === 'ATT' ? 6 : roleGroup === 'MID' ? 3 : 1);

    if (!best || score > best.score) {
      best = {
        match: {
          tacticalPlayer: tp,
          player,
          code: spec.code,
          tier: spec.tier,
          roleGroup,
        },
        score,
      };
    }
  }

  return best ? best.match : null;
}

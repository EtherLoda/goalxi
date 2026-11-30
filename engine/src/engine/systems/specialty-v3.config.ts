import {
  ActiveCoreSpecialty,
  SpecialtyTier,
  TIER_NEGATIVE_MULTIPLIERS,
  TIER_TRIGGER_WEIGHTS,
  TeamTacticCode,
  isActiveSpecialty,
} from '@goalxi/database';
import { Player } from '../../types/player.types';
import { Lane } from '../types/simulation.types';
import { DefensiveLine } from '../types/tactics-config';
import { normalizePositionKey } from '../utils/attribute-calculator';

export type RoleGroup = 'ATT' | 'MID' | 'DEF' | 'GK';

const ATT_SLOTS = new Set([
  'CFL',
  'CF',
  'CFR',
  'ST',
  'LST',
  'RST',
  'LW',
  'RW',
  'AML',
  'AM',
  'AMR',
  'CAM',
  'CAML',
  'CAMR',
  'LAM',
  'RAM',
]);

const MID_SLOTS = new Set([
  'CML',
  'CM',
  'CMR',
  'CMC',
  'LCM',
  'RCM',
  'LM',
  'RM',
  'WML',
  'WMR',
  'DML',
  'DM',
  'DMR',
  'DMF',
  'DMFL',
  'DMFR',
  'CDM',
  'CDM1',
  'CDM2',
]);

const DEF_SLOTS = new Set([
  'CBL',
  'CB',
  'CBR',
  'CD',
  'CDL',
  'CDR',
  'LCB',
  'RCB',
  'LB',
  'RB',
  'LWB',
  'RWB',
  'WBL',
  'WBR',
  'WB',
]);

const WIDE_SLOTS = new Set([
  'LW',
  'RW',
  'AML',
  'AMR',
  'CAML',
  'CAMR',
  'LAM',
  'RAM',
  'LM',
  'RM',
  'WML',
  'WMR',
  'LB',
  'RB',
  'LWB',
  'RWB',
  'WBL',
  'WBR',
]);

const LEFT_SLOTS = new Set([
  'CFL',
  'LW',
  'AML',
  'CAML',
  'LAM',
  'CML',
  'LCM',
  'LM',
  'WML',
  'DML',
  'DMFL',
  'CBL',
  'CDL',
  'LCB',
  'LB',
  'LWB',
  'WBL',
]);

const RIGHT_SLOTS = new Set([
  'CFR',
  'RW',
  'AMR',
  'CAMR',
  'RAM',
  'CMR',
  'RCM',
  'RM',
  'WMR',
  'DMR',
  'DMFR',
  'CBR',
  'CDR',
  'RCB',
  'RB',
  'RWB',
  'WBR',
]);

/**
 * Resolve a player's coarse role group (`ATT` / `MID` / `DEF` / `GK`).
 * Checks both raw slot keys (`lineupSlotKey` / `positionKey` — preserving
 * `CFL`/`CFR` which `SLOT_KEY_NORMALIZER` does not fold) and the normalized key.
 */
export function resolveRoleGroup(
  positionKey: string,
  lineupSlotKey?: string,
): RoleGroup {
  const candidates = [
    lineupSlotKey?.toUpperCase(),
    positionKey?.toUpperCase(),
    normalizePositionKey(positionKey ?? '')?.toUpperCase(),
  ];

  for (const key of candidates) {
    if (!key) continue;
    if (key === 'GK') return 'GK';
    if (ATT_SLOTS.has(key)) return 'ATT';
    if (MID_SLOTS.has(key)) return 'MID';
    if (DEF_SLOTS.has(key)) return 'DEF';
  }
  return 'MID';
}

export function isWideSlot(
  positionKey: string,
  lineupSlotKey?: string,
): boolean {
  const raw = (lineupSlotKey || positionKey || '').toUpperCase();
  const norm = normalizePositionKey(positionKey || '').toUpperCase();
  return WIDE_SLOTS.has(raw) || WIDE_SLOTS.has(norm);
}

export function resolveSlotLane(
  positionKey: string,
  lineupSlotKey?: string,
): Lane | 'any' {
  const raw = (lineupSlotKey || positionKey || '').toUpperCase();
  if (LEFT_SLOTS.has(raw)) return 'left';
  if (RIGHT_SLOTS.has(raw)) return 'right';
  if (raw === 'GK') return 'center';
  return 'center';
}

/**
 * 9 × 4 Role-fit matrix (`docs/specialty-v3-design.md` §1.3).
 * Controls both budget weight $W$ and proactive draw probabilities.
 * Secondary roles use 0.5; incompatible GK/outfield combinations use 0.
 */
export const ROLE_FIT_MATRIX: Record<
  ActiveCoreSpecialty,
  Record<RoleGroup, number>
> = {
  AERIAL_THREAT: { ATT: 1.0, MID: 0.5, DEF: 1.0, GK: 1.0 },
  SPEEDSTER: { ATT: 1.0, MID: 1.0, DEF: 1.0, GK: 1.0 },
  PLAYMAKER: { ATT: 1.0, MID: 1.0, DEF: 0.5, GK: 0.5 },
  WALL: { ATT: 0.5, MID: 0.5, DEF: 1.0, GK: 1.0 },
  COMPOSED: { ATT: 1.0, MID: 1.0, DEF: 1.0, GK: 1.0 },
  PHYSICAL_BEAST: { ATT: 1.0, MID: 1.0, DEF: 1.0, GK: 0.5 },
  DRIBBLER: { ATT: 1.0, MID: 1.0, DEF: 0.5, GK: 0.0 },
  TACKLER: { ATT: 0.5, MID: 1.0, DEF: 1.0, GK: 0.0 },
  POACHER: { ATT: 1.0, MID: 0.5, DEF: 0.5, GK: 0.0 },
};

export function getRoleFit(
  code: ActiveCoreSpecialty,
  roleGroup: RoleGroup,
): number {
  return ROLE_FIT_MATRIX[code][roleGroup] ?? 0;
}

export interface ActiveSpecialtyInfo {
  code: ActiveCoreSpecialty;
  tier: SpecialtyTier;
}

/**
 * Read a player's active v3 specialty + tier. Returns `null` when the
 * player has no specialty or carries a legacy/retired code.
 */
export function getActiveSpecialty(
  player: Player | undefined | null,
): ActiveSpecialtyInfo | null {
  const code = player?.attributes?.coreSpecialty;
  if (!isActiveSpecialty(code)) return null;
  const tier = (player?.attributes?.coreSpecialtyTier ?? 'SILVER') as SpecialtyTier;
  return { code, tier };
}

export function getTierTriggerWeight(tier: SpecialtyTier): number {
  return TIER_TRIGGER_WEIGHTS[tier] ?? 1.0;
}

export function getTierNegativeMult(tier: SpecialtyTier): number {
  return TIER_NEGATIVE_MULTIPLIERS[tier] ?? 1.0;
}

export function scaleOverrideDelta(
  silverDelta: number,
  tier: SpecialtyTier,
): number {
  return silverDelta * getTierTriggerWeight(tier);
}

/**
 * Retained physical baseline #1: PHYSICAL_BEAST reduces injury probability
 * globally (`SILVER 0.92 / GOLD 0.86 / DIAMOND 0.78`).
 */
export function getPhysicalBeastInjuryMultiplier(
  player: Player | undefined | null,
): number {
  const spec = getActiveSpecialty(player);
  if (!spec || spec.code !== 'PHYSICAL_BEAST') return 1.0;
  switch (spec.tier) {
    case 'DIAMOND':
      return 0.78;
    case 'GOLD':
      return 0.86;
    case 'SILVER':
    default:
      return 0.92;
  }
}

/**
 * Retained physical baseline #2: PHYSICAL_BEAST decays fitness slower
 * from minute 60 onward (`SILVER 0.75 / GOLD 0.65 / DIAMOND 0.55`).
 */
export function getPhysicalBeastLateDecayMultiplier(
  player: Player | undefined | null,
  minute: number,
): number {
  if (minute < 60) return 1.0;
  const spec = getActiveSpecialty(player);
  if (!spec || spec.code !== 'PHYSICAL_BEAST') return 1.0;
  switch (spec.tier) {
    case 'DIAMOND':
      return 0.55;
    case 'GOLD':
      return 0.65;
    case 'SILVER':
    default:
      return 0.75;
  }
}

/**
 * Tactic synergy multiplier on proactive selection weight (`docs/specialty-v3-design.md` §4.1).
 */
export function getTacticWeightMult(
  code: ActiveCoreSpecialty,
  roleGroup: RoleGroup,
  isWide: boolean,
  ownTactic?: TeamTacticCode | null,
  oppDefLine?: DefensiveLine | null,
): number {
  let mult = 1.0;

  switch (ownTactic) {
    case TeamTacticCode.WINGS:
      if (code === 'PLAYMAKER' && isWide) mult *= 1.35;
      else if (code === 'SPEEDSTER' && (isWide || roleGroup === 'ATT')) mult *= 1.25;
      else if (code === 'AERIAL_THREAT' && roleGroup === 'ATT') mult *= 1.3;
      else if (code === 'COMPOSED' && roleGroup === 'MID') mult *= 0.85;
      break;
    case TeamTacticCode.CENTRAL:
      if (code === 'PLAYMAKER' && !isWide && roleGroup !== 'GK') mult *= 1.35;
      else if (code === 'DRIBBLER' && (roleGroup === 'ATT' || roleGroup === 'MID')) mult *= 1.25;
      else if (code === 'POACHER') mult *= 1.25;
      break;
    case TeamTacticCode.COUNTER:
      if (code === 'SPEEDSTER') mult *= 1.35;
      else if (code === 'PLAYMAKER' && (roleGroup === 'DEF' || roleGroup === 'GK')) mult *= 1.3;
      else if (code === 'TACKLER' && (roleGroup === 'MID' || roleGroup === 'DEF')) mult *= 1.25;
      break;
    case TeamTacticCode.HIGH_PRESS:
      if (code === 'TACKLER' && (roleGroup === 'ATT' || roleGroup === 'MID')) mult *= 1.35;
      else if (code === 'PHYSICAL_BEAST') mult *= 1.25;
      else if (code === 'POACHER') mult *= 1.2;
      break;
    case TeamTacticCode.POSSESSION:
      if (code === 'PLAYMAKER') mult *= 1.3;
      else if (code === 'DRIBBLER') mult *= 1.25;
      else if (code === 'COMPOSED') mult *= 1.2;
      break;
    default:
      break;
  }

  if (oppDefLine === DefensiveLine.HIGH) {
    if (code === 'SPEEDSTER' && (roleGroup === 'ATT' || roleGroup === 'MID')) {
      mult *= 1.4;
    } else if (code === 'PLAYMAKER' && !isWide) {
      mult *= 1.25;
    }
  } else if (oppDefLine === DefensiveLine.LOW) {
    if (code === 'DRIBBLER') mult *= 1.25;
    else if (code === 'AERIAL_THREAT' && roleGroup === 'ATT') mult *= 1.25;
  }

  return mult;
}

/**
 * Weather multiplier on proactive selection weight (`docs/specialty-v3-design.md` §4.2).
 */
export function getWeatherPosMult(
  code: ActiveCoreSpecialty,
  weather: string,
): number {
  switch (weather) {
    case 'sunny':
      if (code === 'DRIBBLER' || code === 'SPEEDSTER' || code === 'PLAYMAKER') {
        return 1.2;
      }
      return 1.0;
    case 'rainy':
      if (code === 'PHYSICAL_BEAST' || code === 'TACKLER' || code === 'POACHER') {
        return 1.2;
      }
      if (code === 'DRIBBLER' || code === 'PLAYMAKER') return 0.85;
      return 1.0;
    case 'windy':
      if (code === 'DRIBBLER') return 1.2;
      if (code === 'AERIAL_THREAT' || code === 'PLAYMAKER') return 0.85;
      return 1.0;
    case 'foggy':
      if (code === 'POACHER' || code === 'COMPOSED') return 1.2;
      if (code === 'PLAYMAKER') return 0.85;
      return 1.0;
    case 'snowy':
      if (code === 'PHYSICAL_BEAST' || code === 'AERIAL_THREAT') return 1.25;
      if (code === 'SPEEDSTER' || code === 'DRIBBLER') return 0.85;
      return 1.0;
    case 'cloudy':
    default:
      return 1.0;
  }
}

export function getWeatherGlobalNegMult(weather: string): number {
  switch (weather) {
    case 'sunny':
      return 0.8;
    case 'foggy':
      return 1.4;
    case 'rainy':
      return 1.6;
    case 'windy':
      return 1.6;
    case 'snowy':
      return 1.7;
    case 'cloudy':
    default:
      return 1.0;
  }
}

/**
 * Compute per-candidate relative risk score for Track C negative events.
 * Includes mild baseline risk so negative events can still occasionally
 * occur in neutral games (~0.25/match in typical games) while spiking under
 * adverse weather, low fitness, or tactical counters.
 */
export function getCandidateNegativeRisk(
  code: ActiveCoreSpecialty,
  roleGroup: RoleGroup,
  weather: string,
  fitnessFactor: number,
  ownTactic?: TeamTacticCode | null,
  oppTactic?: TeamTacticCode | null,
  oppDefLine?: DefensiveLine | null,
  scoreDiff: number = 0,
): number {
  const fit = getRoleFit(code, roleGroup);
  if (fit <= 0) return 0;

  let risk = 1.0 * fit;

  // Low fitness raises risk across physical/technical execution
  if (fitnessFactor < 0.72) {
    risk *= 1.7;
  } else if (fitnessFactor < 0.85) {
    risk *= 1.25;
  }

  switch (code) {
    case 'DRIBBLER':
      if (weather === 'rainy' || weather === 'snowy') risk *= 1.9;
      if (oppTactic === TeamTacticCode.HIGH_PRESS) risk *= 1.35;
      break;
    case 'AERIAL_THREAT':
      if (weather === 'windy') risk *= 2.0;
      if (weather === 'foggy') risk *= 1.35;
      break;
    case 'SPEEDSTER':
      if (weather === 'snowy' || weather === 'rainy') risk *= 1.7;
      if (oppDefLine === DefensiveLine.LOW && roleGroup === 'ATT') risk *= 1.5;
      break;
    case 'PLAYMAKER':
      if (oppTactic === TeamTacticCode.HIGH_PRESS) risk *= 1.6;
      if (weather === 'rainy' || weather === 'foggy') risk *= 1.4;
      break;
    case 'TACKLER':
      if (ownTactic === TeamTacticCode.HIGH_PRESS) risk *= 1.55;
      if (weather === 'rainy' || weather === 'snowy') risk *= 1.5;
      break;
    case 'WALL':
      if (weather === 'rainy' || weather === 'snowy') risk *= 1.35;
      else risk *= 0.75; // steady anchor in clear weather
      break;
    case 'PHYSICAL_BEAST':
      if (ownTactic === TeamTacticCode.HIGH_PRESS) risk *= 1.35;
      break;
    case 'POACHER':
      if (oppDefLine === DefensiveLine.LOW) risk *= 1.3;
      if (weather === 'foggy') risk *= 0.85;
      break;
    case 'COMPOSED':
      // Never embarrasses COMPOSED while trailing or tied in clutch moments
      if (scoreDiff <= 1) return 0;
      risk *= 0.65;
      break;
  }

  return risk;
}

/**
 * Silver-tier Track B CRN counterfactual deltas (`scaleOverrideDelta` applies
 * `SILVER 0.75 / GOLD 1.00 / DIAMOND 1.35`).
 */
export const OVERRIDE_DELTAS = {
  AERIAL_HEADER_ATT: 0.14,
  AERIAL_HEADER_DEF: 0.14,
  POACHER_FINISH: 0.12,
  POACHER_REBOUND_CHAIN_PROB: 0.07,
  PHYSICAL_FINISH: 0.12,
  PHYSICAL_LATE_FINISH: 0.17,
  WALL_GK_SAVE: 0.15,
  WALL_DEF_BLOCK_PROB: 0.10,
  COMPOSED_PENALTY: 0.18,
  COMPOSED_FK: 0.15,
  COMPOSED_LATE_FINISH: 0.18,
  COMPOSED_GK_CLUTCH: 0.18,
  COMPOSED_RESTRAINT_PROB: 0.50,
  SPEEDSTER_GK_SWEEP_PROB: 0.14,
  SPEEDSTER_DEF_RECOVERY_PROB: 0.12,
  DRIBBLER_PUSH: 0.20,
  TACKLER_PUSH_DEF: 0.14,
} as const;

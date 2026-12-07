import { GAME_SETTINGS } from "../constants/game.constants";
import { currentGameDay } from "../utils/game-clock";

/**
 * Maximum agent commission rate charged when selling a non-mother-club player
 * held for 0 days. Discourages rapid transfer-market flipping.
 */
export const TRANSFER_AGENT_FEE_MAX_RATE = 0.12;

/**
 * Permanent baseline agent commission rate:
 *   - always applies when a club sells one of its own mother-club players
 *     (initial founding squad or academy graduate);
 *   - also acts as the floor once any signed player has been held for at
 *     least `TRANSFER_AGENT_FEE_FULL_TENURE_SEASONS` seasons.
 */
export const TRANSFER_AGENT_FEE_MIN_RATE = 0.03;

/**
 * Number of seasons of club tenure required for a signed player to reach
 * the 5% floor rate.
 */
export const TRANSFER_AGENT_FEE_FULL_TENURE_SEASONS = 3;

/**
 * Full-tenure threshold in game days (`3 * GAME_SETTINGS.DAYS_PER_YEAR` = 231).
 */
export const TRANSFER_AGENT_FEE_FULL_TENURE_DAYS =
  TRANSFER_AGENT_FEE_FULL_TENURE_SEASONS * GAME_SETTINGS.DAYS_PER_YEAR;

export interface TransferAgentFeeResult {
  daysHeld: number;
  isMotherClub: boolean;
  rate: number;
  fee: number;
  netProceeds: number;
}

/**
 * Returns true when the selling club is the player's mother club (founding
 * club or academy that promoted him).
 */
export function isSellingFromMotherClub(
  player: { motherClubId?: number | string | null },
  sellerTeamId?: number | string | null,
): boolean {
  return Boolean(
    player.motherClubId &&
      sellerTeamId &&
      player.motherClubId === sellerTeamId,
  );
}

/**
 * Single continuous formula for transfer agent commission rate:
 *
 *   - If `isMotherClub` is true -> fixed 3.00% (`TRANSFER_AGENT_FEE_MIN_RATE`).
 *   - Otherwise:
 *       t    = clamp(daysHeld / (3 * DAYS_PER_YEAR), 0, 1)
 *       rate = 0.03 + 0.09 * (1 - t)
 *
 * Examples for non-mother-club transfers (77 days/season, full tenure = 231d):
 *   -   0 days (same day):  12.00%
 *   -  77 days (1 season):   9.00%
 *   - 132 days (~1.71 sn):   6.86%
 *   - 154 days (2 seasons):  6.00%
 *   - 231+ days (3+ sn):     3.00% (fixed floor)
 */
export function calculateTransferAgentFeeRate(
  daysHeld: number,
  isMotherClub: boolean = false,
): number {
  if (isMotherClub) {
    return TRANSFER_AGENT_FEE_MIN_RATE;
  }
  const safeDays = Number.isFinite(daysHeld) ? Math.max(0, daysHeld) : 0;
  const fullTenureDays = Math.max(1, TRANSFER_AGENT_FEE_FULL_TENURE_DAYS);
  const progress = Math.min(1, safeDays / fullTenureDays);
  return (
    TRANSFER_AGENT_FEE_MIN_RATE +
    (TRANSFER_AGENT_FEE_MAX_RATE - TRANSFER_AGENT_FEE_MIN_RATE) *
      (1 - progress)
  );
}

/**
 * Compute the transfer agent commission deducted from the seller's gross sale
 * proceeds. The commission leaves the economy (money sink) rather than being
 * transferred to another club.
 */
export function calculateTransferAgentFee(
  amount: number,
  daysHeld: number,
  isMotherClub: boolean = false,
): TransferAgentFeeResult {
  const safeAmount =
    Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
  const safeDays = Number.isFinite(daysHeld) ? Math.max(0, daysHeld) : 0;
  const rate = calculateTransferAgentFeeRate(safeDays, isMotherClub);
  const fee = Math.round(safeAmount * rate);
  return {
    daysHeld: safeDays,
    isMotherClub,
    rate,
    fee,
    netProceeds: Math.max(0, safeAmount - fee),
  };
}

/**
 * Resolve the canonical game-day when `player` joined his current club, or
 * `null` when the player is a free agent (no `teamId`) or has no timestamp.
 *
 * Resolution priority:
 *   1. `player.joinedTeamDay` (written on team onboarding, youth promotion
 *      preserving academy entry day, and transfer settlement).
 *   2. `player.createdAt` (legacy fallback for pre-migration rows).
 */
export function resolvePlayerJoinedTeamDay(player: {
  teamId?: number | null;
  joinedTeamDay?: number | null;
  createdAt?: Date | string | null;
}): number | null {
  if (!player.teamId) {
    return null;
  }

  if (
    player.joinedTeamDay !== null &&
    player.joinedTeamDay !== undefined &&
    Number.isFinite(player.joinedTeamDay)
  ) {
    return player.joinedTeamDay;
  }

  if (player.createdAt) {
    const createdDate =
      player.createdAt instanceof Date
        ? player.createdAt
        : new Date(player.createdAt);
    if (!Number.isNaN(createdDate.getTime())) {
      return currentGameDay(createdDate);
    }
  }

  return null;
}

/**
 * Resolve how many game days the selling club has held `player`.
 *
 * Resolution priority:
 *   1. `player.joinedTeamDay` (canonical game-day timestamp written on team
 *      onboarding, youth promotion, and transfer settlement).
 *   2. `player.createdAt` (legacy fallback for pre-migration rows).
 *   3. `TRANSFER_AGENT_FEE_FULL_TENURE_DAYS` (safe floor fallback when neither
 *      field is present, e.g. synthetic test fixtures).
 */
export function resolvePlayerDaysHeld(
  player: {
    joinedTeamDay?: number | null;
    createdAt?: Date | string | null;
  },
  today: number = currentGameDay(),
): number {
  if (
    player.joinedTeamDay !== null &&
    player.joinedTeamDay !== undefined &&
    Number.isFinite(player.joinedTeamDay)
  ) {
    return Math.max(0, today - player.joinedTeamDay);
  }

  if (player.createdAt) {
    const createdDate =
      player.createdAt instanceof Date
        ? player.createdAt
        : new Date(player.createdAt);
    if (!Number.isNaN(createdDate.getTime())) {
      return Math.max(0, today - currentGameDay(createdDate));
    }
  }

  return TRANSFER_AGENT_FEE_FULL_TENURE_DAYS;
}

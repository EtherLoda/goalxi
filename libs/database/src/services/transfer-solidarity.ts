import { GAME_SETTINGS } from "../constants/game.constants";

/**
 * Lifelong solidarity share paid to a player's mother club (`motherClubId`)
 * on every senior transfer where the seller is not the mother club itself.
 */
export const TRANSFER_MOTHER_CLUB_SOLIDARITY_RATE = 0.02;

/**
 * Tiered solidarity share paid to a player's immediate previous club
 * (`previousClubId`) based on how long the player was held there:
 *   - < 0.5 season (< 38 days): 0% (short flip does not earn development credit)
 *   - >= 0.5 season (38 days):  1%
 *   - >= 1 season   (77 days):  2%
 *   - >= 2 seasons  (154 days): 3%
 *
 * Ordered descending by `minDays`.
 */
export const TRANSFER_PREVIOUS_CLUB_SOLIDARITY_TIERS: ReadonlyArray<{
  readonly minDays: number;
  readonly rate: number;
}> = Object.freeze([
  { minDays: 2 * GAME_SETTINGS.DAYS_PER_YEAR, rate: 0.03 },
  { minDays: 1 * GAME_SETTINGS.DAYS_PER_YEAR, rate: 0.02 },
  { minDays: Math.floor(GAME_SETTINGS.DAYS_PER_YEAR / 2), rate: 0.01 },
]);

export function calculatePreviousClubSolidarityRate(
  previousClubDays: number | null | undefined,
): number {
  if (
    previousClubDays === null ||
    previousClubDays === undefined ||
    !Number.isFinite(previousClubDays) ||
    previousClubDays < 0
  ) {
    return 0;
  }
  for (const tier of TRANSFER_PREVIOUS_CLUB_SOLIDARITY_TIERS) {
    if (previousClubDays >= tier.minDays) {
      return tier.rate;
    }
  }
  return 0;
}

export interface TransferSolidarityInput {
  amount: number;
  sellerTeamId: number;
  motherClubId?: number | null;
  previousClubId?: number | null;
  previousClubDays?: number | null;
}

export interface TransferSolidarityPayout {
  teamId: number;
  amount: number;
  rate: number;
  motherRate: number;
  previousRate: number;
  motherAmount: number;
  previousAmount: number;
  isMotherClub: boolean;
  isPreviousClub: boolean;
}

export interface TransferSolidarityResult {
  motherClubId: number | null;
  motherRate: number;
  motherAmount: number;
  previousClubId: number | null;
  previousRate: number;
  previousAmount: number;
  totalRate: number;
  totalAmount: number;
  /**
   * Deduplicated payouts per beneficiary club (sorted by `teamId` ASC for
   * deterministic locking). When `motherClubId === previousClubId`, both
   * shares stack into a single payout (up to 5%).
   */
  payouts: TransferSolidarityPayout[];
}

/**
 * Compute senior transfer solidarity deductions paid out of the seller's gross
 * sale proceeds to the player's mother club (fixed 2%) and immediate previous
 * club (tiered 0-3% by tenure at that club).
 *
 * Rules:
 *  - A club never pays solidarity to itself (`teamId === sellerTeamId` skipped).
 *  - When the mother club is also the immediate previous club, both shares
 *    stack (2% + 0..3% = up to 5%) into one combined payout.
 *  - When the buyer is the mother club or previous club (buyback), the share
 *    still applies normally — deducted from seller and credited to buyer.
 */
export function calculateTransferSolidarity(
  input: TransferSolidarityInput,
): TransferSolidarityResult {
  const safeAmount =
    Number.isFinite(input.amount) && input.amount > 0
      ? Math.floor(input.amount)
      : 0;

  const motherClubId =
    input.motherClubId && input.motherClubId !== input.sellerTeamId
      ? input.motherClubId
      : null;
  const motherRate = motherClubId ? TRANSFER_MOTHER_CLUB_SOLIDARITY_RATE : 0;
  const motherAmount = motherClubId ? Math.round(safeAmount * motherRate) : 0;

  const rawPreviousRate = calculatePreviousClubSolidarityRate(
    input.previousClubDays,
  );
  const previousClubId =
    input.previousClubId &&
    input.previousClubId !== input.sellerTeamId &&
    rawPreviousRate > 0
      ? input.previousClubId
      : null;
  const previousRate = previousClubId ? rawPreviousRate : 0;
  const previousAmount = previousClubId
    ? Math.round(safeAmount * previousRate)
    : 0;

  const byTeam = new Map<number, TransferSolidarityPayout>();
  if (motherClubId && motherAmount > 0) {
    byTeam.set(motherClubId, {
      teamId: motherClubId,
      amount: motherAmount,
      rate: motherRate,
      motherRate,
      previousRate: 0,
      motherAmount,
      previousAmount: 0,
      isMotherClub: true,
      isPreviousClub: false,
    });
  }
  if (previousClubId && previousAmount > 0) {
    const existing = byTeam.get(previousClubId);
    if (existing) {
      existing.amount += previousAmount;
      existing.rate = Number((existing.rate + previousRate).toFixed(4));
      existing.previousRate = previousRate;
      existing.previousAmount = previousAmount;
      existing.isPreviousClub = true;
    } else {
      byTeam.set(previousClubId, {
        teamId: previousClubId,
        amount: previousAmount,
        rate: previousRate,
        motherRate: 0,
        previousRate,
        motherAmount: 0,
        previousAmount,
        isMotherClub: false,
        isPreviousClub: true,
      });
    }
  }

  const payouts = [...byTeam.values()].sort((a, b) => a.teamId - b.teamId);

  return {
    motherClubId,
    motherRate,
    motherAmount,
    previousClubId,
    previousRate,
    previousAmount,
    totalRate: Number((motherRate + previousRate).toFixed(4)),
    totalAmount: motherAmount + previousAmount,
    payouts,
  };
}

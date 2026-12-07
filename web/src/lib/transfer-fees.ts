/**
 * Client-side mirror of `@goalxi/database`'s transfer agent commission
 * (3% floor / 12% day-0 flip over 3 seasons = 231 game days) and transfer
 * solidarity (2% lifelong mother club + tiered 0-3% immediate previous club,
 * stackable up to 5%).
 *
 * Used strictly for seller fee previews in the listing dialog; authoritative
 * settlement runs in `orchestrator/src/processors/transfer.processor.ts`.
 */

const DAYS_PER_YEAR = 77;
export const AGENT_FEE_MIN_RATE = 0.03;
export const AGENT_FEE_MAX_RATE = 0.12;
export const AGENT_FEE_FULL_TENURE_DAYS = 3 * DAYS_PER_YEAR;
export const MOTHER_CLUB_SOLIDARITY_RATE = 0.02;

export function estimateAgentFeeRate(
  daysAtClub: number | null | undefined,
  isMotherClub: boolean,
): number {
  if (isMotherClub) return AGENT_FEE_MIN_RATE;
  const safeDays =
    typeof daysAtClub === "number" && Number.isFinite(daysAtClub)
      ? Math.max(0, daysAtClub)
      : AGENT_FEE_FULL_TENURE_DAYS;
  const progress = Math.min(1, safeDays / AGENT_FEE_FULL_TENURE_DAYS);
  return (
    AGENT_FEE_MIN_RATE +
    (AGENT_FEE_MAX_RATE - AGENT_FEE_MIN_RATE) * (1 - progress)
  );
}

export function estimatePreviousClubRate(
  previousClubDays: number | null | undefined,
): number {
  if (
    typeof previousClubDays !== "number" ||
    !Number.isFinite(previousClubDays) ||
    previousClubDays < Math.floor(DAYS_PER_YEAR / 2)
  ) {
    return 0;
  }
  if (previousClubDays >= 2 * DAYS_PER_YEAR) return 0.03;
  if (previousClubDays >= 1 * DAYS_PER_YEAR) return 0.02;
  return 0.01;
}

export interface TransferFeeBreakdown {
  agentRate: number;
  agentFee: number;
  motherRate: number;
  motherFee: number;
  previousRate: number;
  previousFee: number;
  sameBeneficiary: boolean;
  totalRate: number;
  totalDeductions: number;
  netProceeds: number;
}

export function estimateTransferFeeBreakdown(input: {
  amount: number;
  sellerTeamId?: number | null;
  daysAtClub?: number | null;
  isMotherClub?: boolean;
  motherClubId?: number | null;
  previousClubId?: number | null;
  previousClubDays?: number | null;
}): TransferFeeBreakdown {
  const safeAmount =
    Number.isFinite(input.amount) && input.amount > 0
      ? Math.floor(input.amount)
      : 0;
  const isMother = Boolean(input.isMotherClub);
  const agentRate = estimateAgentFeeRate(input.daysAtClub, isMother);
  const agentFee = Math.round(safeAmount * agentRate);

  const motherEligible = Boolean(
    input.motherClubId && input.motherClubId !== input.sellerTeamId,
  );
  const motherRate = motherEligible ? MOTHER_CLUB_SOLIDARITY_RATE : 0;
  const motherFee = motherEligible ? Math.round(safeAmount * motherRate) : 0;

  const rawPrevRate = estimatePreviousClubRate(input.previousClubDays);
  const prevEligible = Boolean(
    input.previousClubId &&
      input.previousClubId !== input.sellerTeamId &&
      rawPrevRate > 0,
  );
  const previousRate = prevEligible ? rawPrevRate : 0;
  const previousFee = prevEligible ? Math.round(safeAmount * previousRate) : 0;

  const totalDeductions = agentFee + motherFee + previousFee;
  return {
    agentRate,
    agentFee,
    motherRate,
    motherFee,
    previousRate,
    previousFee,
    sameBeneficiary: Boolean(
      motherEligible && prevEligible && input.motherClubId === input.previousClubId,
    ),
    totalRate: agentRate + motherRate + previousRate,
    totalDeductions,
    netProceeds: Math.max(0, safeAmount - totalDeductions),
  };
}

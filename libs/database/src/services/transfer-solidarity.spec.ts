import {
  calculatePreviousClubSolidarityRate,
  calculateTransferSolidarity,
  TRANSFER_MOTHER_CLUB_SOLIDARITY_RATE,
} from "./transfer-solidarity";

describe("transfer-solidarity", () => {
  it("evaluates previous-club solidarity tiers by tenure in game days", () => {
    expect(calculatePreviousClubSolidarityRate(null)).toBe(0);
    expect(calculatePreviousClubSolidarityRate(0)).toBe(0);
    expect(calculatePreviousClubSolidarityRate(37)).toBe(0);
    expect(calculatePreviousClubSolidarityRate(38)).toBe(0.01);
    expect(calculatePreviousClubSolidarityRate(76)).toBe(0.01);
    expect(calculatePreviousClubSolidarityRate(77)).toBe(0.02);
    expect(calculatePreviousClubSolidarityRate(153)).toBe(0.02);
    expect(calculatePreviousClubSolidarityRate(154)).toBe(0.03);
    expect(calculatePreviousClubSolidarityRate(400)).toBe(0.03);
  });

  it("pays 2% to mother club and 0-3% to previous club as separate payouts when distinct", () => {
    const res = calculateTransferSolidarity({
      amount: 1_000_000,
      sellerTeamId: 10,
      motherClubId: 3,
      previousClubId: 7,
      previousClubDays: 100, // 1..2 seasons -> 2%
    });

    expect(res.motherRate).toBe(TRANSFER_MOTHER_CLUB_SOLIDARITY_RATE);
    expect(res.motherAmount).toBe(20_000);
    expect(res.previousRate).toBe(0.02);
    expect(res.previousAmount).toBe(20_000);
    expect(res.totalRate).toBe(0.04);
    expect(res.totalAmount).toBe(40_000);
    expect(res.payouts).toEqual([
      {
        teamId: 3,
        amount: 20_000,
        rate: 0.02,
        motherRate: 0.02,
        previousRate: 0,
        motherAmount: 20_000,
        previousAmount: 0,
        isMotherClub: true,
        isPreviousClub: false,
      },
      {
        teamId: 7,
        amount: 20_000,
        rate: 0.02,
        motherRate: 0,
        previousRate: 0.02,
        motherAmount: 0,
        previousAmount: 20_000,
        isMotherClub: false,
        isPreviousClub: true,
      },
    ]);
  });

  it("stacks mother club and previous club shares into one combined payout when they are the same club", () => {
    const res = calculateTransferSolidarity({
      amount: 1_000_000,
      sellerTeamId: 10,
      motherClubId: 3,
      previousClubId: 3,
      previousClubDays: 200, // >= 2 seasons -> 3%
    });

    expect(res.totalRate).toBe(0.05);
    expect(res.totalAmount).toBe(50_000);
    expect(res.payouts).toEqual([
      {
        teamId: 3,
        amount: 50_000,
        rate: 0.05,
        motherRate: 0.02,
        previousRate: 0.03,
        motherAmount: 20_000,
        previousAmount: 30_000,
        isMotherClub: true,
        isPreviousClub: true,
      },
    ]);
  });

  it("skips self-payout when seller is the mother club or previous club", () => {
    const motherSells = calculateTransferSolidarity({
      amount: 1_000_000,
      sellerTeamId: 3,
      motherClubId: 3,
      previousClubId: null,
      previousClubDays: null,
    });
    expect(motherSells.totalAmount).toBe(0);
    expect(motherSells.payouts).toEqual([]);

    const shortFlipPrev = calculateTransferSolidarity({
      amount: 1_000_000,
      sellerTeamId: 10,
      motherClubId: 3,
      previousClubId: 7,
      previousClubDays: 10, // < 38d -> 0%
    });
    expect(shortFlipPrev.previousClubId).toBeNull();
    expect(shortFlipPrev.previousAmount).toBe(0);
    expect(shortFlipPrev.totalAmount).toBe(20_000);
    expect(shortFlipPrev.payouts).toHaveLength(1);
    expect(shortFlipPrev.payouts[0].teamId).toBe(3);
  });
});

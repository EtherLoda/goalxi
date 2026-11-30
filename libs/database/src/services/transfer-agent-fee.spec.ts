import { GAME_SETTINGS } from "../constants/game.constants";
import { currentGameDay } from "../utils/game-clock";
import {
  calculateTransferAgentFee,
  calculateTransferAgentFeeRate,
  isSellingFromMotherClub,
  resolvePlayerDaysHeld,
  TRANSFER_AGENT_FEE_FULL_TENURE_DAYS,
  TRANSFER_AGENT_FEE_MAX_RATE,
  TRANSFER_AGENT_FEE_MIN_RATE,
} from "./transfer-agent-fee";

describe("transfer-agent-fee", () => {
  it("defines full tenure as exactly 3 seasons (3 * DAYS_PER_YEAR = 231 days)", () => {
    expect(TRANSFER_AGENT_FEE_FULL_TENURE_DAYS).toBe(
      3 * GAME_SETTINGS.DAYS_PER_YEAR,
    );
    expect(TRANSFER_AGENT_FEE_FULL_TENURE_DAYS).toBe(231);
  });

  it("evaluates the single continuous linear formula from 15% down to 5% for non-mother-club players", () => {
    // Day 0 -> 15%
    expect(calculateTransferAgentFeeRate(0)).toBeCloseTo(
      TRANSFER_AGENT_FEE_MAX_RATE,
      8,
    );
    // 1 season (77d) -> 11.6667%
    expect(calculateTransferAgentFeeRate(77)).toBeCloseTo(
      0.05 + (0.1 * 2) / 3,
      8,
    );
    // 132 days -> 0.05 + 0.10 * (1 - 132/231) = 0.05 + 0.10 * (3/7) ≈ 9.2857%
    expect(calculateTransferAgentFeeRate(132)).toBeCloseTo(
      0.05 + (0.1 * 3) / 7,
      8,
    );
    // 2 seasons (154d) -> 8.3333%
    expect(calculateTransferAgentFeeRate(154)).toBeCloseTo(
      0.05 + 0.1 / 3,
      8,
    );
    // 3 seasons (231d) -> fixed 5%
    expect(calculateTransferAgentFeeRate(231)).toBeCloseTo(
      TRANSFER_AGENT_FEE_MIN_RATE,
      8,
    );
    // Beyond 3 seasons -> stays fixed at 5%
    expect(calculateTransferAgentFeeRate(500)).toBeCloseTo(
      TRANSFER_AGENT_FEE_MIN_RATE,
      8,
    );
  });

  it("always charges fixed 5% when selling a mother-club player regardless of days held", () => {
    expect(calculateTransferAgentFeeRate(0, true)).toBeCloseTo(
      TRANSFER_AGENT_FEE_MIN_RATE,
      8,
    );
    expect(calculateTransferAgentFeeRate(50, true)).toBeCloseTo(
      TRANSFER_AGENT_FEE_MIN_RATE,
      8,
    );
    expect(calculateTransferAgentFeeRate(132, true)).toBeCloseTo(
      TRANSFER_AGENT_FEE_MIN_RATE,
      8,
    );

    const day0MotherClub = calculateTransferAgentFee(1_000_000, 0, true);
    expect(day0MotherClub.isMotherClub).toBe(true);
    expect(day0MotherClub.rate).toBeCloseTo(0.05, 8);
    expect(day0MotherClub.fee).toBe(50_000);
    expect(day0MotherClub.netProceeds).toBe(950_000);
  });

  it("identifies mother-club sales accurately via isSellingFromMotherClub", () => {
    expect(
      isSellingFromMotherClub({ motherClubId: "club-a" }, "club-a"),
    ).toBe(true);
    expect(
      isSellingFromMotherClub({ motherClubId: "club-a" }, "club-b"),
    ).toBe(false);
    expect(isSellingFromMotherClub({ motherClubId: null }, "club-a")).toBe(
      false,
    );
    expect(isSellingFromMotherClub({}, "club-a")).toBe(false);
  });

  it("is strictly monotonically non-increasing with tenure and guards negative/NaN days", () => {
    let prev = calculateTransferAgentFeeRate(0);
    for (let d = 1; d <= 300; d++) {
      const next = calculateTransferAgentFeeRate(d);
      expect(next).toBeLessThanOrEqual(prev);
      expect(next).toBeGreaterThanOrEqual(TRANSFER_AGENT_FEE_MIN_RATE);
      prev = next;
    }

    expect(calculateTransferAgentFeeRate(-10)).toBeCloseTo(
      TRANSFER_AGENT_FEE_MAX_RATE,
      8,
    );
    expect(calculateTransferAgentFeeRate(Number.NaN)).toBeCloseTo(
      TRANSFER_AGENT_FEE_MAX_RATE,
      8,
    );
  });

  it("calculates rounded agent fee and net seller proceeds accurately", () => {
    const day0 = calculateTransferAgentFee(1_000_000, 0);
    expect(day0.fee).toBe(150_000);
    expect(day0.netProceeds).toBe(850_000);

    const day132 = calculateTransferAgentFee(1_000_000, 132);
    expect(day132.fee).toBe(92_857);
    expect(day132.netProceeds).toBe(907_143);

    const day231 = calculateTransferAgentFee(1_000_000, 231);
    expect(day231.fee).toBe(50_000);
    expect(day231.netProceeds).toBe(950_000);

    const zeroAmount = calculateTransferAgentFee(0, 10);
    expect(zeroAmount.fee).toBe(0);
    expect(zeroAmount.netProceeds).toBe(0);
  });

  describe("resolvePlayerDaysHeld", () => {
    it("prefers joinedTeamDay when present and clamps future days to 0", () => {
      expect(resolvePlayerDaysHeld({ joinedTeamDay: 19_900 }, 20_032)).toBe(
        132,
      );
      expect(resolvePlayerDaysHeld({ joinedTeamDay: 20_100 }, 20_032)).toBe(0);
    });

    it("falls back to createdAt for legacy players without joinedTeamDay", () => {
      const createdAt = new Date("2026-01-01T00:00:00Z");
      const today = currentGameDay(createdAt) + 100;
      expect(resolvePlayerDaysHeld({ joinedTeamDay: null, createdAt }, today)).toBe(
        100,
      );
    });

    it("defaults to full tenure when both joinedTeamDay and createdAt are missing", () => {
      expect(resolvePlayerDaysHeld({}, 20_000)).toBe(
        TRANSFER_AGENT_FEE_FULL_TENURE_DAYS,
      );
    });
  });
});

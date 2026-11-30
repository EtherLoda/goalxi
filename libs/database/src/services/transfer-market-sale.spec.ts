import type { PlayerSkills } from "../entities/player.entity";
import { MARKET_SALE_FLAGS } from "../entities/transfer-market-sale.entity";
import { buildMarketSale, MarketSaleInput } from "./transfer-market-sale";

const current: PlayerSkills = {
  physical: { pace: 12.4, strength: 9 },
  technical: { finishing: 6, passing: 14.25, dribbling: 13, defending: 5 },
  mental: { positioning: 11, composure: 10.5 },
  setPieces: { freeKicks: 18, penalties: 18 },
};
const potential: PlayerSkills = {
  physical: { pace: 15, strength: 11 },
  technical: { finishing: 8, passing: 16, dribbling: 15, defending: 7 },
  mental: { positioning: 13, composure: 12 },
  setPieces: { freeKicks: 20, penalties: 20 },
};

const input = (over: Partial<MarketSaleInput> = {}): MarketSaleInput => ({
  transferTransactionId: "tx-1",
  auction: {
    id: "auction-1",
    startPrice: 500_000,
    bidHistory: [{ teamId: "a" }, { teamId: "b" }, { teamId: "a" }],
  },
  player: {
    id: 42,
    name: "Li Ming",
    createdDay: 1000,
    isGoalkeeper: false,
    position: "CM",
    currentSkills: current,
    potentialSkills: potential,
    coreSpecialty: "PLAYMAKER",
    coreSpecialtyTier: "SILVER",
    experience: 3.5,
    currentInjuryValue: 0,
  },
  seller: { id: "seller", name: "Shanghai" },
  buyer: { id: "buyer", name: "Beijing" },
  price: 1_200_000,
  season: 4,
  gameDay: 1000 + 21 * 77 + 30,
  settledAt: new Date("2026-11-23T12:00:00Z"),
  ...over,
});

describe("buildMarketSale", () => {
  it("freezes age, price and the auction shape", () => {
    const row = buildMarketSale(input());
    expect(row.ageDays).toBe(21 * 77 + 30);
    expect(row.price).toBe(1_200_000);
    expect(row.startPrice).toBe(500_000);
    expect(row.bidCount).toBe(3);
    expect(row.distinctBidders).toBe(2);
    expect(row.playerName).toBe("Li Ming");
    expect(row.sellerTeamName).toBe("Shanghai");
    expect(row.buyerTeamName).toBe("Beijing");
    expect(row.flags).toBe(0);
  });

  it("takes the four strongest non-set-piece skills and flattens them", () => {
    const row = buildMarketSale(input());
    expect(row.topSkills).toEqual(["passing", "dribbling", "pace", "positioning"]);
    expect(row.passing).toBe(14.25);
    expect(row.reflexes).toBeNull();
    expect(row.positionGroup).toBe("OUT");
  });

  it("stores the 0-20 potential level from potential skills", () => {
    // top 4 potential = 16, 15, 15, 13 → 14.75 → 14
    expect(buildMarketSale(input()).potentialLevel).toBe(14);
  });

  it("flags no competition, start-price sales and injuries", () => {
    const row = buildMarketSale(
      input({
        auction: { id: "auction-1", startPrice: 1_200_000, bidHistory: [{ teamId: "a" }] },
        player: { ...input().player, currentInjuryValue: 3 },
      }),
    );
    expect(row.flags & MARKET_SALE_FLAGS.NO_COMPETITION).toBeTruthy();
    expect(row.flags & MARKET_SALE_FLAGS.AT_START_PRICE).toBeTruthy();
    expect(row.flags & MARKET_SALE_FLAGS.INJURED).toBeTruthy();
    expect(row.injured).toBe(true);
  });

  it("groups goalkeepers separately", () => {
    const gk = buildMarketSale(
      input({
        player: {
          ...input().player,
          isGoalkeeper: true,
          position: "GK",
          currentSkills: {
            physical: { pace: 8, strength: 10 },
            technical: { reflexes: 14, handling: 13, aerial: 12 },
            mental: { positioning: 11, composure: 9 },
            setPieces: { freeKicks: 2, penalties: 2 },
          } as unknown as PlayerSkills,
        },
      }),
    );
    expect(gk.positionGroup).toBe("GK");
    expect(gk.reflexes).toBe(14);
    expect(gk.finishing).toBeNull();
  });

  it("drops the specialty tier when there is no specialty", () => {
    const row = buildMarketSale(
      input({ player: { ...input().player, coreSpecialty: null, coreSpecialtyTier: "SILVER" } }),
    );
    expect(row.coreSpecialtyTier).toBeNull();
  });
});

import type { PlayerSkills } from "../entities/player.entity";
import { MARKET_SALE_FLAGS } from "../entities/transfer-market-sale.entity";
import {
  buildCompareTarget,
  compareAgeGroup,
  compareLevelRules,
  CompareSaleRow,
  compareStats,
  computeMarketIndex,
  dropPriceOutliers,
  isReciprocalTrade,
  runCompare,
  saleMatches,
} from "./transfer-compare";

const DAY = 10_000;
const Y = 77;

const skills = (o: Partial<Record<string, number>> = {}): PlayerSkills => ({
  physical: { pace: o.pace ?? 9, strength: o.strength ?? 6 },
  technical: {
    finishing: o.finishing ?? 5,
    passing: o.passing ?? 11.6,
    dribbling: o.dribbling ?? 10.2,
    defending: o.defending ?? 4,
  },
  mental: { positioning: o.positioning ?? 7, composure: o.composure ?? 10 },
  setPieces: { freeKicks: 19, penalties: 19 },
});
const potential = (lvl: number): PlayerSkills => ({
  physical: { pace: lvl, strength: 1 },
  technical: { finishing: 1, passing: lvl, dribbling: lvl, defending: 1 },
  mental: { positioning: 1, composure: lvl },
  setPieces: { freeKicks: 20, penalties: 20 },
});

const target = (ageYears: number, potLvl = 13) =>
  buildCompareTarget(
    {
      playerId: 1,
      createdDay: DAY - ageYears * Y - 10,
      isGoalkeeper: false,
      currentSkills: skills(),
      potentialSkills: potential(potLvl),
    },
    DAY,
  );

let seq = 0;
const sale = (o: Partial<CompareSaleRow> = {}): CompareSaleRow => ({
  id: `s${++seq}`,
  playerId: 100 + seq,
  price: 1_000_000,
  gameDay: DAY - 3,
  ageDays: 21 * Y + 10,
  positionGroup: "OUT",
  potentialLevel: 13,
  flags: 0,
  excluded: false,
  approximate: false,
  passing: 11.9,
  dribbling: 10.1,
  composure: 10.5,
  pace: 9.4,
  ...o,
});

describe("compareAgeGroup", () => {
  it("splits ages into four groups", () => {
    expect(compareAgeGroup(17)).toBe("youth");
    expect(compareAgeGroup(18)).toBe("youth");
    expect(compareAgeGroup(19)).toBe("developing");
    expect(compareAgeGroup(22)).toBe("developing");
    expect(compareAgeGroup(23)).toBe("prime");
    expect(compareAgeGroup(27)).toBe("prime");
    expect(compareAgeGroup(28)).toBe("veteran");
  });
});

describe("buildCompareTarget", () => {
  it("uses the displayed (floored) value of the four strongest skills", () => {
    const t = target(21);
    expect(t.topSkills).toEqual([
      { key: "passing", level: 11 },
      { key: "dribbling", level: 10 },
      { key: "composure", level: 10 },
      { key: "pace", level: 9 },
    ]);
    expect(t.ageGroup).toBe("developing");
  });
});

describe("saleMatches", () => {
  const t = target(21);
  const L0 = compareLevelRules("developing")[0];

  it("accepts a sale within ±1 displayed level on all four skills", () => {
    expect(saleMatches(t, sale(), L0, DAY)).toBe(true);
    expect(saleMatches(t, sale({ passing: 12.99 }), L0, DAY)).toBe(true);
  });

  it("rejects a skill two displayed levels away", () => {
    expect(saleMatches(t, sale({ passing: 13.0 }), L0, DAY)).toBe(false);
    expect(saleMatches(t, sale({ pace: 7.9 }), L0, DAY)).toBe(false);
  });

  it("applies potential tolerance by level, except for veterans", () => {
    expect(saleMatches(t, sale({ potentialLevel: 15 }), L0, DAY)).toBe(false);
    const vet = target(29);
    const vetRule = compareLevelRules("veteran")[0];
    expect(saleMatches(vet, sale({ ageDays: 29 * Y, potentialLevel: 3 }), vetRule, DAY)).toBe(true);
  });

  it("excludes flagged, buyout, own-player and goalkeeper rows", () => {
    expect(saleMatches(t, sale({ excluded: true }), L0, DAY)).toBe(false);
    expect(saleMatches(t, sale({ flags: MARKET_SALE_FLAGS.BUYOUT }), L0, DAY)).toBe(false);
    expect(saleMatches(t, sale({ playerId: 1 }), L0, DAY)).toBe(false);
    expect(saleMatches(t, sale({ positionGroup: "GK" }), L0, DAY)).toBe(false);
  });

  it("respects the time window and age window", () => {
    expect(saleMatches(t, sale({ gameDay: DAY - 43 }), L0, DAY)).toBe(false);
    expect(saleMatches(t, sale({ ageDays: 23 * Y + 30 }), L0, DAY)).toBe(false);
  });

  it("widens skills to 5 levels for 17-18 year olds", () => {
    const y = target(17);
    const rule = compareLevelRules("youth")[0];
    expect(saleMatches(y, sale({ ageDays: 17 * Y, passing: 13.5 }), rule, DAY)).toBe(true);
  });
});

describe("runCompare", () => {
  it("stops at L0 when five sales match and ranks the closest first", () => {
    // Six sales one displayed level off on passing (12 vs 11), one exact.
    const rows = [1, 2, 3, 4, 5, 6].map((i) => sale({ passing: 12.5, price: i * 100_000 }));
    rows.push(sale({ price: 777_000 }));
    const r = runCompare(target(21), rows, DAY);
    expect(r.level).toBe(0);
    expect(r.sales[0].row.price).toBe(777_000);
    expect(r.stats?.sampleSize).toBe(7);
    expect(r.confidence).toBe("medium");
  });

  it("relaxes to a wider window when L0 has too few", () => {
    const rows = [1, 2, 3, 4, 5].map(() => sale({ gameDay: DAY - 50 }));
    const r = runCompare(target(21), rows, DAY);
    expect(r.level).toBe(1);
    expect(r.windowDays).toBe(77);
  });

  it("returns no stats below three samples", () => {
    const r = runCompare(target(21), [sale(), sale()], DAY);
    expect(r.confidence).toBe("none");
    expect(r.stats).toBeNull();
    expect(r.sales).toHaveLength(2);
  });
});

describe("compareStats", () => {
  it("weights recent sales more heavily in the median", () => {
    const rows = [
      sale({ price: 100, gameDay: DAY }),
      sale({ price: 200, gameDay: DAY }),
      sale({ price: 900, gameDay: DAY - 60 }),
      sale({ price: 950, gameDay: DAY - 60 }),
      sale({ price: 990, gameDay: DAY - 60 }),
    ];
    const s = compareStats(rows, DAY)!;
    expect(s.median).toBeLessThanOrEqual(200);
    expect(s.min).toBe(100);
    expect(s.max).toBe(990);
    expect(s.mean).toBe(628);
  });
});

describe("isReciprocalTrade", () => {
  const s = { sellerTeamId: "a", buyerTeamId: "b", gameDay: DAY };
  it("flags two prior trades between the same pair, either direction", () => {
    expect(
      isReciprocalTrade(s, [
        { sellerTeamId: "b", buyerTeamId: "a", gameDay: DAY - 5 },
        { sellerTeamId: "a", buyerTeamId: "b", gameDay: DAY - 20 },
      ]),
    ).toBe(true);
  });
  it("ignores one prior trade, other pairs and old trades", () => {
    expect(isReciprocalTrade(s, [{ sellerTeamId: "b", buyerTeamId: "a", gameDay: DAY - 5 }])).toBe(false);
    expect(
      isReciprocalTrade(s, [
        { sellerTeamId: "a", buyerTeamId: "c", gameDay: DAY - 5 },
        { sellerTeamId: "c", buyerTeamId: "b", gameDay: DAY - 5 },
      ]),
    ).toBe(false);
    expect(
      isReciprocalTrade(s, [
        { sellerTeamId: "b", buyerTeamId: "a", gameDay: DAY - 40 },
        { sellerTeamId: "a", buyerTeamId: "b", gameDay: DAY - 50 },
      ]),
    ).toBe(false);
  });
});

describe("dropPriceOutliers", () => {
  it("drops uncontested sales over 5x from the median, keeps contested ones", () => {
    const rows = [1, 1, 1, 1, 1].map(() => sale({ price: 1_000_000 }));
    rows.push(sale({ price: 9_000_000, flags: MARKET_SALE_FLAGS.NO_COMPETITION }));
    rows.push(sale({ price: 9_000_000 }));
    rows.push(sale({ price: 100_000, flags: MARKET_SALE_FLAGS.NO_COMPETITION }));
    const kept = dropPriceOutliers(rows).map((r) => r.price);
    expect(kept.filter((p) => p === 9_000_000)).toHaveLength(1);
    expect(kept).not.toContain(100_000);
  });
});

describe("computeMarketIndex", () => {
  it("reports the recent/reference price ratio once there are enough samples", () => {
    const base = { topSkills: ["passing"], passing: 11 };
    const rows = [
      ...Array.from({ length: 12 }, () => ({ ...sale({ price: 1_000_000, gameDay: DAY - 20 }), ...base })),
      ...Array.from({ length: 12 }, () => ({ ...sale({ price: 1_100_000, gameDay: DAY - 2 }), ...base })),
    ];
    const idx = computeMarketIndex(rows, DAY);
    expect(idx.overall?.index).toBeCloseTo(1.1, 2);
    expect(idx.overall?.recentSamples).toBe(12);
    expect(idx.byGroup.OUT?.index).toBeCloseTo(1.1, 2);
  });
  it("returns null with too few samples", () => {
    expect(computeMarketIndex([sale({ gameDay: DAY - 1 })], DAY).overall).toBeNull();
  });
});

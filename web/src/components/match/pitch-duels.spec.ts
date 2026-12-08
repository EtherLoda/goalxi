import { buildDuels, keyZones, mirrorLane, zoneDominance } from "./pitch-duels";
import type { MatchSnapshot } from "./match-pitch-data";

function snapshotWith(
  home: Partial<Record<"left" | "center" | "right", Partial<Record<"atk" | "def" | "pos", number>>>>,
  away: Partial<Record<"left" | "center" | "right", Partial<Record<"atk" | "def" | "pos", number>>>>,
): MatchSnapshot {
  return {
    minute: 30,
    h: {
      ls: {
        left: { atk: 1, def: 2, pos: 3, ...home.left },
        center: { atk: 4, def: 5, pos: 6, ...home.center },
        right: { atk: 7, def: 8, pos: 9, ...home.right },
      } as NonNullable<MatchSnapshot["h"]["ls"]>,
      ps: [],
    },
    a: {
      ls: {
        left: { atk: 10, def: 11, pos: 12, ...away.left },
        center: { atk: 13, def: 14, pos: 15, ...away.center },
        right: { atk: 16, def: 17, pos: 18, ...away.right },
      } as NonNullable<MatchSnapshot["a"]["ls"]>,
      ps: [],
    },
  };
}

const find = (
  zones: ReturnType<typeof buildDuels>,
  column: "homeThird" | "middle" | "awayThird",
  row: "left" | "center" | "right",
) => {
  const zone = zones.find((z) => z.column === column && z.row === row);
  if (!zone) throw new Error(`missing zone ${column}/${row}`);
  return zone;
};

describe("mirrorLane", () => {
  it("puts the home left wing against the away right wing", () => {
    expect(mirrorLane("left")).toBe("right");
    expect(mirrorLane("right")).toBe("left");
    expect(mirrorLane("center")).toBe("center");
  });
});

describe("buildDuels", () => {
  it("returns nine zones in row-major order", () => {
    const zones = buildDuels(snapshotWith({}, {}));
    expect(zones).toHaveLength(9);
    expect(zones.map((z) => `${z.row}/${z.column}`)).toEqual([
      "left/homeThird",
      "left/middle",
      "left/awayThird",
      "center/homeThird",
      "center/middle",
      "center/awayThird",
      "right/homeThird",
      "right/middle",
      "right/awayThird",
    ]);
  });

  it("pairs home defence with away attack in the home third", () => {
    const zone = find(buildDuels(snapshotWith({}, {})), "homeThird", "left");
    expect(zone.homePhase).toBe("def");
    expect(zone.awayPhase).toBe("atk");
    expect(zone.awayLane).toBe("right");
    // home left def = 2, away right atk = 16
    expect(zone.home).toBe(2);
    expect(zone.away).toBe(16);
  });

  it("pairs possession with possession in the middle", () => {
    const zone = find(buildDuels(snapshotWith({}, {})), "middle", "center");
    expect(zone.homePhase).toBe("pos");
    expect(zone.awayPhase).toBe("pos");
    expect(zone.home).toBe(6);
    expect(zone.away).toBe(15);
  });

  it("pairs home attack with away defence in the away third", () => {
    const zone = find(buildDuels(snapshotWith({}, {})), "awayThird", "right");
    expect(zone.homePhase).toBe("atk");
    expect(zone.awayPhase).toBe("def");
    expect(zone.awayLane).toBe("left");
    // home right atk = 7, away left def = 11
    expect(zone.home).toBe(7);
    expect(zone.away).toBe(11);
  });

  it("reads the away side from the mirrored band, not the same key", () => {
    const zones = buildDuels(
      snapshotWith({ right: { atk: 5 } }, { left: { def: 5 }, right: { def: 9 } }),
    );
    // Home right wing meets the away LEFT back (5), never the away right (9).
    expect(find(zones, "awayThird", "right").away).toBe(5);
    expect(find(zones, "awayThird", "right").home).toBe(5);
  });

  it("splits the zone by share of the two ratings", () => {
    const zone = find(buildDuels(snapshotWith({}, {})), "middle", "left");
    // home left pos 3 vs away right pos 18 → 3/21
    expect(zone.homeShare).toBeCloseTo(3 / 21, 6);
  });

  it("falls back to an even split when both ratings are zero", () => {
    const zones = buildDuels(
      snapshotWith({ center: { pos: 0 } }, { center: { pos: 0 } }),
    );
    expect(find(zones, "middle", "center").homeShare).toBe(0.5);
  });

  it("treats a snapshot without lane strengths as all zeroes", () => {
    const zones = buildDuels({ minute: 0, h: { ps: [] }, a: { ps: [] } });
    expect(zones).toHaveLength(9);
    for (const zone of zones) {
      expect(zone.home).toBe(0);
      expect(zone.away).toBe(0);
      expect(zone.homeShare).toBe(0.5);
    }
  });
});

describe("zoneDominance", () => {
  it("treats 49%–51% as even, but awards 48%/52% to the stronger side", () => {
    expect(zoneDominance({ homeShare: 0.51 })).toEqual({ side: null, strength: 0, pct: 50, chevrons: 0 });
    expect(zoneDominance({ homeShare: 0.49 }).side).toBeNull();
    expect(zoneDominance({ homeShare: 0.52 })).toMatchObject({ side: "home", pct: 52, chevrons: 1 });
    expect(zoneDominance({ homeShare: 0.48 })).toMatchObject({ side: "away", pct: 52, chevrons: 1 });
  });

  it("gives the zone to the side with the larger share", () => {
    const home = zoneDominance({ homeShare: 8.8 / 14 });
    expect(home.side).toBe("home");
    expect(home.pct).toBe(63);
    const away = zoneDominance({ homeShare: 3.8 / 10 });
    expect(away.side).toBe("away");
    expect(away.pct).toBe(62);
  });

  it("scales tint and arrows with the size of the edge", () => {
    expect(zoneDominance({ homeShare: 0.54 }).chevrons).toBe(1);
    expect(zoneDominance({ homeShare: 0.59 }).chevrons).toBe(2);
    expect(zoneDominance({ homeShare: 0.63 }).chevrons).toBe(3);
    expect(zoneDominance({ homeShare: 0.8 }).strength).toBe(1);
    expect(zoneDominance({ homeShare: 0.425 }).strength).toBeCloseTo(0.5, 6);
  });
});

describe("keyZones", () => {
  it("picks home's strongest and away's strongest zone", () => {
    const zones = buildDuels(snapshotWith({}, {}));
    const { best, worst } = keyZones(
      zones.map((z, i) => ({ ...z, homeShare: [0.6, 0.5, 0.7, 0.4, 0.5, 0.5, 0.3, 0.5, 0.5][i] })),
    );
    expect(best?.homeShare).toBe(0.7);
    expect(worst?.homeShare).toBe(0.3);
  });

  it("returns null for a side that holds nothing", () => {
    const zones = buildDuels(snapshotWith({}, {})).map((z) => ({ ...z, homeShare: 0.6 }));
    const { best, worst } = keyZones(zones);
    expect(best).not.toBeNull();
    expect(worst).toBeNull();
  });
});

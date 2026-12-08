/**
 * pitch-duels.ts — the geometry behind the "阵容评级" pitch map.
 *
 * The old panel was a 3×3 table: rows ATK / POS / DEF, columns LEFT /
 * CENTRE / RIGHT, each cell comparing the two teams' *same* phase in the
 * *same* lane. That reads as a spreadsheet, and it puts the home left
 * winger next to the away left winger — who never actually face each
 * other on the pitch.
 *
 * This module turns the same `ls` numbers into **duels**, laid out where
 * they happen on the grass:
 *
 *   ┌──────────────┬──────────────┬──────────────┐
 *   │ home def     │ home pos     │ home atk     │
 *   │  vs away atk │  vs away pos │  vs away def │
 *   ├──────────────┼──────────────┼──────────────┤
 *   │            … three lanes down the pitch    │
 *   └──────────────┴──────────────┴──────────────┘
 *
 * Lane mirroring: the home side defends the left goal (facing right), the
 * away side defends the right goal (facing left). Facing opposite ways
 * means their left wings are on *opposite* touchlines, so home's left
 * band meets the away side's *right* band. `mirrorLane` encodes that, and
 * it is why the map needs no "L / C / R" captions — the position on the
 * pitch says which band it is.
 */

import type { Lane, MatchSnapshot } from "./match-pitch-data";

export type DuelPhase = "atk" | "pos" | "def";

/** Columns of the map, home end → away end. */
export type DuelColumn = "homeThird" | "middle" | "awayThird";

export interface DuelZone {
  /** Where on the pitch this duel happens. */
  column: DuelColumn;
  /** Band across the pitch, in the home team's frame (top → bottom). */
  row: Lane;
  /** Same band in the away team's frame — always the mirror of `row`. */
  awayLane: Lane;
  /** Which rating of the home side is being tested here. */
  homePhase: DuelPhase;
  /** Which rating of the away side is doing the testing. */
  awayPhase: DuelPhase;
  /** Home rating (0–10 display magnitude). */
  home: number;
  /** Away rating (0–10 display magnitude). */
  away: number;
  /** Home's share of the duel, 0–1. 0.5 when both sides read zero. */
  homeShare: number;
}

/** Bands in screen order: home's left touchline is the top of the map. */
const ROWS: readonly Lane[] = ["left", "center", "right"];

const COLUMNS: ReadonlyArray<{
  column: DuelColumn;
  homePhase: DuelPhase;
  awayPhase: DuelPhase;
}> = [
  { column: "homeThird", homePhase: "def", awayPhase: "atk" },
  { column: "middle", homePhase: "pos", awayPhase: "pos" },
  { column: "awayThird", homePhase: "atk", awayPhase: "def" },
];

const MIRROR: Record<Lane, Lane> = {
  left: "right",
  center: "center",
  right: "left",
};

/** The band on the other touchline for the opposing team. */
export function mirrorLane(lane: Lane): Lane {
  return MIRROR[lane];
}

/**
 * Within this many share points of 50% a zone reads as "even" — 0.015 aligns
 * with whole-percentage rounding so 49%–51% is even while 48%/52% and wider
 * are awarded to the stronger side.
 */
export const EVEN_THRESHOLD = 0.015;
/** Share advantage at which the zone tint reaches full strength. */
export const FULL_DOMINANCE = 0.15;

export interface ZoneDominance {
  /** Who holds the zone; `null` inside the even band. */
  side: "home" | "away" | null;
  /** 0–1 tint strength: |share − 0.5| scaled to `FULL_DOMINANCE`. */
  strength: number;
  /** The winning side's share as a whole percentage (50 when even). */
  pct: number;
  /** Arrow count, 1–3, for a held zone; 0 when even. */
  chevrons: 0 | 1 | 2 | 3;
}

/**
 * How one zone should be painted on the heat map: a single colour (the
 * side that holds it) whose depth is the size of the edge, so 51/49 is
 * nearly clear and 63/37 glows.
 */
export function zoneDominance(zone: Pick<DuelZone, "homeShare">): ZoneDominance {
  const adv = zone.homeShare - 0.5;
  const abs = Math.abs(adv);
  if (abs < EVEN_THRESHOLD) return { side: null, strength: 0, pct: 50, chevrons: 0 };
  const strength = Math.min(abs / FULL_DOMINANCE, 1);
  return {
    side: adv > 0 ? "home" : "away",
    strength,
    pct: Math.round(Math.max(zone.homeShare, 1 - zone.homeShare) * 100),
    chevrons: strength > 2 / 3 ? 3 : strength > 1 / 3 ? 2 : 1,
  };
}

/**
 * The two zones worth pointing at: where home is strongest and where the
 * away side is strongest. Either is `null` when that side holds nothing
 * beyond the even band.
 */
export function keyZones(zones: readonly DuelZone[]): {
  best: DuelZone | null;
  worst: DuelZone | null;
} {
  let best: DuelZone | null = null;
  let worst: DuelZone | null = null;
  for (const zone of zones) {
    if (zone.homeShare >= 0.5 + EVEN_THRESHOLD && (!best || zone.homeShare > best.homeShare)) best = zone;
    if (zone.homeShare <= 0.5 - EVEN_THRESHOLD && (!worst || zone.homeShare < worst.homeShare)) worst = zone;
  }
  return { best, worst };
}

/**
 * Nine duels in row-major order, so a CSS `grid-cols-3` fills the map the
 * way it is drawn: top band left→right, then the middle band, then the
 * bottom one.
 */
export function buildDuels(snapshot: MatchSnapshot): DuelZone[] {
  const zones: DuelZone[] = [];
  for (const row of ROWS) {
    const awayLane = mirrorLane(row);
    for (const column of COLUMNS) {
      // The simulator emits lane strengths already on the 0–10 display
      // magnitude (see `formatLanes`); older snapshots may lack `ls`.
      const home = snapshot.h.ls?.[row]?.[column.homePhase] ?? 0;
      const away = snapshot.a.ls?.[awayLane]?.[column.awayPhase] ?? 0;
      const total = home + away;
      zones.push({
        column: column.column,
        row,
        awayLane,
        homePhase: column.homePhase,
        awayPhase: column.awayPhase,
        home,
        away,
        homeShare: total === 0 ? 0.5 : home / total,
      });
    }
  }
  return zones;
}

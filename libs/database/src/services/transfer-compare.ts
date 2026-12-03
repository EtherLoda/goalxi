import type { PlayerSkills } from "../entities/player.entity";
import { MARKET_SALE_FLAGS } from "../entities/transfer-market-sale.entity";
import { derivePotentialLevel, topSkillEntries } from "./potential";

/**
 * Transfer compare matching (docs/design/transfer-compare-plan.md §4).
 * Pure: the api loads candidate rows, this decides which are comparable,
 * ranks them and computes the price statistics.
 */

export const COMPARE_DAYS_PER_YEAR = 77;
export const COMPARE_MIN_SAMPLES = 5;
export const COMPARE_MIN_FOR_STATS = 3;
export const COMPARE_MAX_RESULTS = 10;
export const COMPARE_HALF_LIFE_DAYS = 21;

export type CompareAgeGroup = "youth" | "developing" | "prime" | "veteran";

/** 17-18 potential · 19-22 leaning potential · 23-27 leaning ability · 28+ ability (D12). */
export function compareAgeGroup(ageYears: number): CompareAgeGroup {
  if (ageYears <= 18) return "youth";
  if (ageYears <= 22) return "developing";
  if (ageYears <= 27) return "prime";
  return "veteran";
}

/** Skills are shown as whole numbers; matching uses the shown value (D11). */
export function displaySkill(value: number): number {
  return Math.floor(value);
}

export interface CompareLevelRule {
  /** Half-width of the skill window in displayed levels (1 → 3 levels). */
  skillHalfWidth: number;
  /** How many of the top skills must match. */
  skillCount: number;
  ageYears: number;
  windowDays: number;
  /** Potential tolerance in levels; null = potential is ignored. */
  potentialTolerance: number | null;
}

const POTENTIAL_TOLERANCE: Record<CompareAgeGroup, readonly number[] | null> = {
  youth: [1, 1, 2, 3],
  developing: [1, 1, 2, 3],
  prime: [2, 2, 3, 4],
  veteran: null,
};

/** L0..L3 relaxation table (§4.6). */
export function compareLevelRules(group: CompareAgeGroup): CompareLevelRule[] {
  const youth = group === "youth";
  const pot = POTENTIAL_TOLERANCE[group];
  const base = [
    // Widened 2026-11-23 so thin markets still reach five samples.
    { skillHalfWidth: youth ? 2 : 1, skillCount: 4, ageYears: 1, windowDays: 42 },
    { skillHalfWidth: youth ? 2 : 1, skillCount: 4, ageYears: 1, windowDays: COMPARE_DAYS_PER_YEAR },
    { skillHalfWidth: youth ? 3 : 2, skillCount: 4, ageYears: 1.5, windowDays: COMPARE_DAYS_PER_YEAR },
    { skillHalfWidth: youth ? 3 : 2, skillCount: 3, ageYears: 2, windowDays: 2 * COMPARE_DAYS_PER_YEAR },
  ];
  return base.map((r, i) => ({ ...r, potentialTolerance: pot ? pot[i] : null }));
}

/** Widest window any level can need; the api uses it to bound its query. */
export const COMPARE_MAX_WINDOW_DAYS = 2 * COMPARE_DAYS_PER_YEAR;
export const COMPARE_MAX_AGE_DAYS = 2 * COMPARE_DAYS_PER_YEAR;

/**
 * Snapshots older than this are deleted daily (3 seasons = the widest
 * compare window of 2 seasons + 1 season kept for P3 calibration).
 */
export const MARKET_SALE_RETENTION_DAYS = 3 * COMPARE_DAYS_PER_YEAR;

export interface CompareTargetInput {
  playerId: number;
  createdDay: number;
  isGoalkeeper: boolean;
  currentSkills: PlayerSkills;
  potentialSkills: PlayerSkills;
  coreSpecialty?: string | null;
  coreSpecialtyTier?: string | null;
}

export interface CompareTopSkill {
  key: string;
  level: number;
}

export interface CompareTarget {
  playerId: number;
  ageDays: number;
  ageYears: number;
  ageGroup: CompareAgeGroup;
  positionGroup: "GK" | "OUT";
  potentialLevel: number;
  topSkills: CompareTopSkill[];
  coreSpecialty: string | null;
  coreSpecialtyTier: string | null;
}

export function buildCompareTarget(input: CompareTargetInput, gameDay: number): CompareTarget {
  const ageDays = Math.max(0, gameDay - input.createdDay);
  const ageYears = Math.floor(ageDays / COMPARE_DAYS_PER_YEAR);
  return {
    playerId: input.playerId,
    ageDays,
    ageYears,
    ageGroup: compareAgeGroup(ageYears),
    positionGroup: input.isGoalkeeper ? "GK" : "OUT",
    potentialLevel: derivePotentialLevel(input.potentialSkills),
    topSkills: topSkillEntries(input.currentSkills).map(([key, v]) => ({
      key,
      level: displaySkill(v),
    })),
    coreSpecialty: input.coreSpecialty ?? null,
    coreSpecialtyTier: input.coreSpecialty ? (input.coreSpecialtyTier ?? null) : null,
  };
}

/** The fields of a `transfer_market_sale` row the matcher reads. */
export interface CompareSaleRow {
  id: string;
  playerId: number;
  price: number;
  gameDay: number;
  ageDays: number;
  positionGroup: string;
  potentialLevel: number;
  coreSpecialty?: string | null;
  coreSpecialtyTier?: string | null;
  flags: number;
  excluded: boolean;
  approximate: boolean;
  [skill: string]: unknown;
}

function skillValue(row: CompareSaleRow, key: string): number | null {
  const v = row[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function saleMatches(
  target: CompareTarget,
  row: CompareSaleRow,
  rule: CompareLevelRule,
  gameDay: number,
): boolean {
  if (row.excluded) return false;
  if (row.flags & MARKET_SALE_FLAGS.BUYOUT) return false;
  if (row.playerId === target.playerId) return false;
  if (row.positionGroup !== target.positionGroup) return false;
  if (gameDay - row.gameDay > rule.windowDays) return false;
  if (Math.abs(row.ageDays - target.ageDays) > rule.ageYears * COMPARE_DAYS_PER_YEAR) return false;
  if (
    rule.potentialTolerance !== null &&
    Math.abs(row.potentialLevel - target.potentialLevel) > rule.potentialTolerance
  ) {
    return false;
  }
  for (const skill of target.topSkills.slice(0, rule.skillCount)) {
    const v = skillValue(row, skill.key);
    if (v === null) return false;
    if (Math.abs(displaySkill(v) - skill.level) > rule.skillHalfWidth) return false;
  }
  return true;
}

const POTENTIAL_WEIGHT: Record<CompareAgeGroup, number> = {
  youth: 1.0,
  developing: 0.7,
  prime: 0.4,
  veteran: 0,
};

/** Smaller is closer (§4.5). */
export function compareDistance(target: CompareTarget, row: CompareSaleRow): number {
  let skills = 0;
  for (const s of target.topSkills) {
    const v = skillValue(row, s.key);
    skills += v === null ? 3 : Math.abs(displaySkill(v) - s.level);
  }
  skills /= Math.max(1, target.topSkills.length);
  const specialty =
    (row.coreSpecialty ?? null) !== target.coreSpecialty
      ? 1
      : (row.coreSpecialtyTier ?? null) !== target.coreSpecialtyTier
        ? 0.5
        : 0;
  return (
    Math.abs(row.ageDays - target.ageDays) / COMPARE_DAYS_PER_YEAR +
    skills +
    POTENTIAL_WEIGHT[target.ageGroup] * Math.abs(row.potentialLevel - target.potentialLevel) +
    0.3 * specialty
  );
}

/** Sample weight: time decay × approximate × flags (§4.7, §5.2). */
export function saleWeight(row: CompareSaleRow, gameDay: number): number {
  let w = Math.pow(0.5, Math.max(0, gameDay - row.gameDay) / COMPARE_HALF_LIFE_DAYS);
  if (row.approximate) w *= 0.5;
  if (row.flags & MARKET_SALE_FLAGS.NO_COMPETITION) w *= 0.7;
  else if (row.flags & MARKET_SALE_FLAGS.AT_START_PRICE) w *= 0.7;
  if (row.flags & MARKET_SALE_FLAGS.INJURED) w *= 0.5;
  return w;
}

export interface CompareStats {
  median: number;
  p25: number;
  p75: number;
  mean: number;
  min: number;
  max: number;
  sampleSize: number;
}

/** Weighted quantile: smallest price whose cumulative weight reaches q. */
function weightedQuantile(items: Array<{ price: number; w: number }>, q: number): number {
  const sorted = [...items].sort((a, b) => a.price - b.price);
  const total = sorted.reduce((s, x) => s + x.w, 0);
  if (total <= 0) return sorted[Math.floor((sorted.length - 1) * q)].price;
  let acc = 0;
  for (const x of sorted) {
    acc += x.w;
    if (acc >= q * total - 1e-9) return x.price;
  }
  return sorted[sorted.length - 1].price;
}

export function compareStats(
  rows: CompareSaleRow[],
  gameDay: number,
): CompareStats | null {
  if (rows.length < COMPARE_MIN_FOR_STATS) return null;
  const items = rows.map((r) => ({ price: r.price, w: saleWeight(r, gameDay) }));
  const prices = rows.map((r) => r.price);
  return {
    median: weightedQuantile(items, 0.5),
    p25: weightedQuantile(items, 0.25),
    p75: weightedQuantile(items, 0.75),
    mean: Math.round(prices.reduce((a, b) => a + b, 0) / prices.length),
    min: Math.min(...prices),
    max: Math.max(...prices),
    sampleSize: rows.length,
  };
}

export type CompareConfidence = "high" | "medium" | "low" | "none";

export interface CompareResult<T extends CompareSaleRow> {
  target: CompareTarget;
  level: number;
  confidence: CompareConfidence;
  windowDays: number;
  stats: CompareStats | null;
  sales: Array<{ row: T; similarity: number }>;
}

/**
 * Walk L0..L3 until at least {@link COMPARE_MIN_SAMPLES} sales match, then
 * rank by distance and keep the closest {@link COMPARE_MAX_RESULTS}.
 */
export function runCompare<T extends CompareSaleRow>(
  target: CompareTarget,
  rawCandidates: T[],
  gameDay: number,
): CompareResult<T> {
  const candidates = dropPriceOutliers(rawCandidates);
  const rules = compareLevelRules(target.ageGroup);
  let level = rules.length - 1;
  let matched: T[] = [];
  for (let i = 0; i < rules.length; i++) {
    matched = candidates.filter((r) => saleMatches(target, r, rules[i], gameDay));
    if (matched.length >= COMPARE_MIN_SAMPLES) {
      level = i;
      break;
    }
  }
  const ranked = matched
    .map((row) => ({ row, d: compareDistance(target, row) }))
    .sort((a, b) => a.d - b.d || b.row.gameDay - a.row.gameDay)
    .slice(0, COMPARE_MAX_RESULTS);
  const sample = ranked.map((x) => x.row);
  const n = sample.length;
  const confidence: CompareConfidence =
    n < COMPARE_MIN_FOR_STATS
      ? "none"
      : level <= 1 && n >= 8
        ? "high"
        : n >= COMPARE_MIN_SAMPLES && level < 3
          ? "medium"
          : "low";
  return {
    target,
    level,
    confidence,
    windowDays: rules[level].windowDays,
    stats: confidence === "none" ? null : compareStats(sample, gameDay),
    sales: ranked.map((x) => ({ row: x.row, similarity: Math.round((1 / (1 + x.d)) * 100) / 100 })),
  };
}

// ---------------------------------------------------------------------------
// P2 — fraud / outlier handling (§5) and the market index (§6)
// ---------------------------------------------------------------------------

/** Window for the reciprocal-trade rule, in game days (§5.1). */
export const FRAUD_WINDOW_DAYS = 28;
/** Two clubs trading with each other this often in the window is suspect. */
export const FRAUD_RECIPROCAL_MIN = 2;
/** Uncontested sales this far from the pool median are dropped (§5.1). */
export const OUTLIER_FACTOR = 5;

export interface PriorTrade {
  sellerTeamId: number | string;
  buyerTeamId: number | string;
  gameDay: number;
}

/**
 * §5.1: the two clubs already traded with each other (either direction)
 * at least {@link FRAUD_RECIPROCAL_MIN} times in the window — the new sale
 * is likely money being moved between accounts, not a market price.
 */
export function isReciprocalTrade(
  sale: {
    sellerTeamId: number | string;
    buyerTeamId: number | string;
    gameDay: number;
  },
  prior: ReadonlyArray<PriorTrade>,
): boolean {
  const pair = new Set([sale.sellerTeamId, sale.buyerTeamId]);
  const count = prior.filter(
    (p) =>
      sale.gameDay - p.gameDay <= FRAUD_WINDOW_DAYS &&
      sale.gameDay >= p.gameDay &&
      pair.has(p.sellerTeamId) &&
      pair.has(p.buyerTeamId) &&
      p.sellerTeamId !== p.buyerTeamId,
  ).length;
  return count >= FRAUD_RECIPROCAL_MIN;
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * §5.1: drop uncontested sales priced more than {@link OUTLIER_FACTOR}×
 * above or below the candidate pool's median. Contested sales are kept —
 * several clubs agreeing on a price is a market signal even if unusual.
 */
export function dropPriceOutliers<T extends CompareSaleRow>(rows: T[]): T[] {
  if (rows.length < 5) return rows;
  const m = median(rows.map((r) => r.price));
  if (m <= 0) return rows;
  return rows.filter((r) => {
    if (!(r.flags & MARKET_SALE_FLAGS.NO_COMPETITION)) return true;
    return r.price <= m * OUTLIER_FACTOR && r.price >= m / OUTLIER_FACTOR;
  });
}

export interface MarketIndexPoint {
  /** Recent prices relative to the reference period; 1.08 = +8%. */
  index: number;
  recentSamples: number;
}

export interface MarketIndex {
  asOfGameDay: number;
  overall: MarketIndexPoint | null;
  byGroup: Partial<Record<"GK" | "OUT", MarketIndexPoint>>;
}

export const MARKET_INDEX_RECENT_DAYS = 7;
export const MARKET_INDEX_REFERENCE_DAYS = 28;
export const MARKET_INDEX_MIN_SAMPLES = 10;

/**
 * §6, simplified: instead of a regression, each recent sale is compared
 * with the reference-period median of its own bucket (position group ×
 * age group × potential level × top-4 ability level), and the index is
 * the median of those ratios. Buckets with no reference sales are skipped.
 */
export function computeMarketIndex(
  rows: ReadonlyArray<CompareSaleRow & { topSkills?: string[] }>,
  gameDay: number,
): MarketIndex {
  const usable = rows.filter(
    (r) => !r.excluded && !(r.flags & MARKET_SALE_FLAGS.BUYOUT) && r.price > 0,
  );
  const ability = (r: CompareSaleRow & { topSkills?: string[] }) => {
    const keys = r.topSkills ?? [];
    const vals = keys
      .map((k) => r[k])
      .filter((v): v is number => typeof v === "number");
    return vals.length ? Math.floor(vals.reduce((a, b) => a + b, 0) / vals.length) : -1;
  };
  const bucket = (r: CompareSaleRow & { topSkills?: string[] }) =>
    [
      r.positionGroup,
      compareAgeGroup(Math.floor(r.ageDays / COMPARE_DAYS_PER_YEAR)),
      r.potentialLevel,
      ability(r),
    ].join("|");

  const recentFrom = gameDay - MARKET_INDEX_RECENT_DAYS;
  const refFrom = recentFrom - MARKET_INDEX_REFERENCE_DAYS;
  const ref = new Map<string, number[]>();
  for (const r of usable) {
    if (r.gameDay >= refFrom && r.gameDay < recentFrom) {
      const k = bucket(r);
      ref.set(k, [...(ref.get(k) ?? []), r.price]);
    }
  }
  const ratios: Record<string, number[]> = { all: [], GK: [], OUT: [] };
  for (const r of usable) {
    if (r.gameDay < recentFrom || r.gameDay > gameDay) continue;
    const prices = ref.get(bucket(r));
    if (!prices?.length) continue;
    const ratio = r.price / median(prices);
    ratios.all.push(ratio);
    ratios[r.positionGroup]?.push(ratio);
  }
  const point = (xs: number[]): MarketIndexPoint | null =>
    xs.length >= MARKET_INDEX_MIN_SAMPLES
      ? { index: Math.round(median(xs) * 100) / 100, recentSamples: xs.length }
      : null;
  const byGroup: MarketIndex["byGroup"] = {};
  for (const g of ["GK", "OUT"] as const) {
    const p = point(ratios[g]);
    if (p) byGroup[g] = p;
  }
  return { asOfGameDay: gameDay, overall: point(ratios.all), byGroup };
}

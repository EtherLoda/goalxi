import type { PlayerSkills } from "../entities/player.entity";
import {
  MARKET_SALE_FLAGS,
  MarketSalePositionGroup,
  TransferMarketSaleEntity,
} from "../entities/transfer-market-sale.entity";
import {
  calculatePotentialAbility,
  derivePotentialLevel,
  topSkillEntries,
} from "./potential";

/** Bump when the snapshot shape changes (e.g. the skill set is reworked). */
export const MARKET_SALE_SNAPSHOT_VERSION = 1;

/** Skills that get a flattened, indexable column. */
export const MARKET_SALE_SKILL_COLUMNS = [
  "pace",
  "strength",
  "finishing",
  "passing",
  "dribbling",
  "defending",
  "positioning",
  "composure",
  "reflexes",
  "handling",
  "aerial",
] as const;

export interface MarketSalePlayerInput {
  id: number;
  name: string;
  createdDay: number;
  isGoalkeeper: boolean;
  position?: string | null;
  currentSkills: PlayerSkills;
  potentialSkills: PlayerSkills;
  coreSpecialty?: string | null;
  coreSpecialtyTier?: string | null;
  specialty?: string | null;
  experience?: number | null;
  currentInjuryValue?: number | null;
}

export interface MarketSaleInput {
  transferTransactionId: string;
  auction: {
    id: string;
    startPrice: number;
    bidHistory?: ReadonlyArray<{ teamId: string }> | null;
  };
  player: MarketSalePlayerInput;
  seller: { id: string; name?: string | null };
  buyer: { id: string; name?: string | null };
  price: number;
  season: number;
  gameDay: number;
  settledAt: Date;
  /** Reserved: buyouts are not recorded yet (transfer-compare D3). */
  isBuyout?: boolean;
}

/** Every numeric skill across physical / technical / mental, by key. */
function flattenSkills(skills: PlayerSkills | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!skills) return out;
  for (const group of ["physical", "technical", "mental"] as const) {
    const block = (skills as unknown as Record<string, unknown>)[group];
    if (!block || typeof block !== "object") continue;
    for (const [k, v] of Object.entries(block as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
  }
  return out;
}

/**
 * Pure snapshot builder for `transfer_market_sale`
 * (transfer-compare-plan.md §3.2). Shared by the settlement processor and
 * the backfill / seed scripts so all rows are built the same way.
 */
export function buildMarketSale(input: MarketSaleInput): TransferMarketSaleEntity {
  const { player, auction } = input;
  const bids = auction.bidHistory ?? [];
  const distinctBidders = new Set(bids.map((b) => b.teamId)).size;
  const injured = (player.currentInjuryValue ?? 0) >= 1;

  let flags = 0;
  if (distinctBidders <= 1) flags |= MARKET_SALE_FLAGS.NO_COMPETITION;
  if (input.price <= auction.startPrice) flags |= MARKET_SALE_FLAGS.AT_START_PRICE;
  if (injured) flags |= MARKET_SALE_FLAGS.INJURED;
  if (input.isBuyout) flags |= MARKET_SALE_FLAGS.BUYOUT;

  const flat = flattenSkills(player.currentSkills);
  const skillColumns: Partial<Record<(typeof MARKET_SALE_SKILL_COLUMNS)[number], number | null>> = {};
  for (const key of MARKET_SALE_SKILL_COLUMNS) {
    skillColumns[key] = key in flat ? Math.round(flat[key] * 100) / 100 : null;
  }

  const positionGroup: MarketSalePositionGroup = player.isGoalkeeper ? "GK" : "OUT";

  return new TransferMarketSaleEntity({
    transferTransactionId: input.transferTransactionId as never,
    auctionId: auction.id as never,
    playerId: player.id,
    playerName: player.name,
    sellerTeamId: input.seller.id as never,
    sellerTeamName: input.seller.name ?? "",
    buyerTeamId: input.buyer.id as never,
    buyerTeamName: input.buyer.name ?? "",
    price: input.price,
    startPrice: auction.startPrice,
    bidCount: bids.length,
    distinctBidders,
    season: input.season,
    gameDay: input.gameDay,
    settledAt: input.settledAt,
    ageDays: Math.max(0, input.gameDay - player.createdDay),
    isGoalkeeper: player.isGoalkeeper,
    position: player.position ?? null,
    positionGroup,
    skills: player.currentSkills,
    topSkills: topSkillEntries(player.currentSkills).map(([k]) => k),
    ...skillColumns,
    potentialAbility: calculatePotentialAbility(player.potentialSkills, player.isGoalkeeper),
    potentialLevel: derivePotentialLevel(player.potentialSkills),
    coreSpecialty: player.coreSpecialty ?? null,
    coreSpecialtyTier: player.coreSpecialty ? (player.coreSpecialtyTier ?? null) : null,
    specialty: player.specialty ?? null,
    experience: player.experience ?? 0,
    injured,
    flags,
    excluded: false,
    approximate: false,
    snapshotVersion: MARKET_SALE_SNAPSHOT_VERSION,
  });
}

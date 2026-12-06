import type { CompareAgeGroup, CompareConfidence, CompareStats } from '@goalxi/database';

export interface TransferCompareTopSkillDto {
  key: string;
  level: number;
  /** Displayed-level window searched at L0, inclusive. */
  range: [number, number];
}

export interface TransferCompareSaleDto {
  id: string;
  playerId: number;
  playerName: string;
  seller: { id: number; name: string };
  buyer: { id: number; name: string };
  price: number;
  gameDaysAgo: number;
  season: number;
  ageYears: number;
  ageDays: number;
  position: string | null;
  potentialLevel: number;
  coreSpecialty: string | null;
  coreSpecialtyTier: string | null;
  similarity: number;
  flags: string[];
  playerReleased?: boolean;
}

/** `GET /transfer/compare` (transfer-compare-plan.md §7.1). */
export interface TransferCompareResDto {
  target: {
    playerId: number;
    ageYears: number;
    ageDays: number;
    ageGroup: CompareAgeGroup;
    positionGroup: 'GK' | 'OUT';
    potentialLevel: number;
    topSkills: TransferCompareTopSkillDto[];
  };
  level: number;
  confidence: CompareConfidence;
  window: { gameDays: number };
  stats: CompareStats | null;
  sales: TransferCompareSaleDto[];
}

/** `GET /transfer/market-tags` — one entry per in-flight auction. */
export interface MarketTagDto {
  auctionId: number;
  /** Current price vs comparable sales; `unknown` when there are too few. */
  tag: 'below' | 'near' | 'above' | 'unknown';
  median: number | null;
  confidence: CompareConfidence;
}

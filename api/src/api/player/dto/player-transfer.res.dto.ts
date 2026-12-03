/** One row of `GET /players/:id/transfers`. */
export interface PlayerTransferResDto {
  id: string;
  date: string;
  season: number;
  price: number;
  /** PWI at the time of sale; null for transfers recorded before 2026-11-24. */
  pwi: number | null;
  pwiDisplay: string | null;
  /** Exact age at the time of sale: whole years + leftover days (0..76). */
  ageYears: number | null;
  ageDays: number | null;
  fromTeam: { id: number | null; name: string | null };
  toTeam: { id: number | null; name: string | null };
}

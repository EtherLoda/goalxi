import { Uuid } from '@/common/types/common.type';
import { AuctionRedisRepository } from '@/redis/auction-redis.repository';
import {
  AuctionEntity,
  AuctionStatus,
  BidRecord,
  calculatePlayerPWI,
  TeamEntity,
  TransferWatchEntity,
} from '@goalxi/database';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';

/** Ended rows stay on the shortlist this long. */
export const SHORTLIST_RETENTION_MS = 48 * 3600_000;

export type ShortlistOutcome =
  | 'leading'
  | 'outbid'
  | 'watching'
  | 'selling'
  | 'bought'
  | 'lost'
  | 'sold'
  | 'unsold'
  | 'ended';

export interface ShortlistRow {
  auctionId: string;
  playerId: number;
  name: string;
  age: number;
  ageDays: number;
  position: string | null;
  isGoalkeeper: boolean;
  pwi: number;
  /** Current price while live; final price once sold. */
  price: number;
  startPrice: number;
  bidCount: number;
  /** My highest bid on this auction, if any. */
  myBid: number | null;
  /** Leading bidder while live, buyer once sold. */
  leaderTeamId: string | null;
  leaderTeamName: string | null;
  sellerTeamId: string;
  sellerTeamName: string | null;
  expiresAt: string;
  /** Set once the auction left ACTIVE/SETTLING. */
  endedAt: string | null;
  outcome: ShortlistOutcome;
  watched: boolean;
}

export interface ShortlistResDto {
  /** ① 竞价中: leading + outbid. */
  bidding: ShortlistRow[];
  /** ② 意向·竞价中: watched, live, not bid on. */
  watching: ShortlistRow[];
  /** ③ 出售中. */
  selling: ShortlistRow[];
  /** ④ 竞价成交 (48h): bought + lost. */
  settled: ShortlistRow[];
  /** ⑤ 已出售 (48h): sold + unsold. */
  sold: ShortlistRow[];
  /** ⑥ 意向·已结束 (48h): watched, never bid on. */
  watchEnded: ShortlistRow[];
}

const LIVE = [AuctionStatus.ACTIVE, AuctionStatus.SETTLING];
const DONE = [AuctionStatus.SOLD, AuctionStatus.EXPIRED, AuctionStatus.CANCELLED];

@Injectable()
export class TransferShortlistService {
  constructor(
    @InjectRepository(AuctionEntity)
    private readonly auctionRepo: Repository<AuctionEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(TransferWatchEntity)
    private readonly watchRepo: Repository<TransferWatchEntity>,
    private readonly auctionRedisRepo: AuctionRedisRepository,
  ) {}

  async getShortlist(userId: Uuid, now = new Date()): Promise<ShortlistResDto> {
    const team = await this.teamRepo.findOneBy({ userId });
    if (!team) throw new NotFoundException('User has no team');
    const teamId = team.id as string;
    const since = new Date(now.getTime() - SHORTLIST_RETENTION_MS);

    const watches = await this.watchRepo.find({ where: { teamId: team.id } });
    const watchedIds = new Set(watches.map((w) => w.auctionId as string));
    const redisBidIds = await this.auctionRedisRepo
      .getTeamBidAuctions(teamId)
      .catch(() => [] as string[]);

    const qb = this.auctionRepo
      .createQueryBuilder('a')
      .leftJoinAndSelect('a.player', 'player')
      .leftJoinAndSelect('a.team', 'team')
      .leftJoinAndSelect('a.currentBidder', 'currentBidder')
      .leftJoinAndSelect('a.winner', 'winner')
      .where(
        new Brackets((w) => {
          w.where('a.teamId = :teamId')
            .orWhere('a.currentBidderId = :teamId')
            .orWhere('a.winnerId = :teamId')
            .orWhere('a.bidHistory @> CAST(:mine AS jsonb)');
          if (redisBidIds.length) w.orWhere('a.id IN (:...redisBidIds)');
          if (watchedIds.size) w.orWhere('a.id IN (:...watchedIds)');
        }),
      )
      .andWhere(
        new Brackets((w) => {
          w.where('a.status IN (:...live)').orWhere(
            'a.status IN (:...done) AND a.updatedAt >= :since',
          );
        }),
      )
      .setParameters({
        teamId,
        mine: JSON.stringify([{ teamId }]),
        redisBidIds,
        watchedIds: [...watchedIds],
        live: LIVE,
        done: DONE,
        since,
      });
    const auctions = await qb.getMany();

    // Live bid history lives in Redis; fall back to the persisted copy.
    const histories = new Map<string, BidRecord[]>();
    for (const a of auctions) {
      let history: BidRecord[] = a.bidHistory ?? [];
      if (LIVE.includes(a.status)) {
        const state = await this.auctionRedisRepo.getAuctionState(a.id).catch(() => null);
        if (state?.bidHistory?.length) history = state.bidHistory;
      }
      histories.set(a.id, history);
    }

    const out: ShortlistResDto = {
      bidding: [],
      watching: [],
      selling: [],
      settled: [],
      sold: [],
      watchEnded: [],
    };

    for (const a of auctions) {
      const history = histories.get(a.id) ?? [];
      const mine = history.filter((b) => b.teamId === teamId);
      const myBid = mine.length ? Math.max(...mine.map((b) => b.amount)) : null;
      const iBid = myBid !== null || a.currentBidderId === teamId || a.winnerId === teamId;
      const isSeller = a.teamId === teamId;
      const live = LIVE.includes(a.status);
      const watched = watchedIds.has(a.id);

      const base = this.row(a, history, myBid, watched);

      if (live) {
        if (isSeller) out.selling.push({ ...base, outcome: 'selling' });
        else if (iBid)
          out.bidding.push({ ...base, outcome: a.currentBidderId === teamId ? 'leading' : 'outbid' });
        else if (watched) out.watching.push({ ...base, outcome: 'watching' });
        continue;
      }

      if (isSeller) {
        out.sold.push({ ...base, outcome: a.status === AuctionStatus.SOLD ? 'sold' : 'unsold' });
      } else if (iBid) {
        if (a.status === AuctionStatus.SOLD) {
          out.settled.push({ ...base, outcome: a.winnerId === teamId ? 'bought' : 'lost' });
        }
      } else if (watched) {
        out.watchEnded.push({ ...base, outcome: 'ended' });
      }
    }

    const byExpiry = (x: ShortlistRow, y: ShortlistRow) =>
      new Date(x.expiresAt).getTime() - new Date(y.expiresAt).getTime();
    const byEnded = (x: ShortlistRow, y: ShortlistRow) =>
      new Date(y.endedAt ?? 0).getTime() - new Date(x.endedAt ?? 0).getTime();
    // Outbid first — that is the row that needs action.
    out.bidding.sort((x, y) =>
      x.outcome === y.outcome ? byExpiry(x, y) : x.outcome === 'outbid' ? -1 : 1,
    );
    out.watching.sort(byExpiry);
    out.selling.sort(byExpiry);
    out.settled.sort(byEnded);
    out.sold.sort(byEnded);
    out.watchEnded.sort(byEnded);
    return out;
  }

  private row(
    a: AuctionEntity,
    history: BidRecord[],
    myBid: number | null,
    watched: boolean,
  ): Omit<ShortlistRow, 'outcome'> {
    const p = a.player!;
    const [age, ageDays] = p.getExactAge();
    const live = LIVE.includes(a.status);
    const leader = a.status === AuctionStatus.SOLD ? a.winner ?? a.currentBidder : a.currentBidder;
    return {
      auctionId: a.id,
      playerId: p.id,
      name: p.name,
      age,
      ageDays,
      position: p.position ?? null,
      isGoalkeeper: !!p.isGoalkeeper,
      pwi: calculatePlayerPWI(p).pwi,
      price: a.currentPrice,
      startPrice: a.startPrice,
      bidCount: history.length,
      myBid,
      leaderTeamId: (leader?.id as string) ?? null,
      leaderTeamName: leader?.name ?? null,
      sellerTeamId: a.teamId,
      sellerTeamName: a.team?.name ?? null,
      expiresAt: a.expiresAt.toISOString(),
      endedAt: live ? null : (a.endsAt ?? a.updatedAt).toISOString(),
      watched,
    };
  }
}


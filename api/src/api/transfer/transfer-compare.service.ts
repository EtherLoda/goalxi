import {
  AuctionEntity,
  AuctionStatus,
  buildCompareTarget,
  COMPARE_MAX_AGE_DAYS,
  COMPARE_MAX_WINDOW_DAYS,
  computeMarketIndex,
  MarketIndex,
  MARKET_INDEX_RECENT_DAYS,
  MARKET_INDEX_REFERENCE_DAYS,
  currentGameDay,
  MARKET_SALE_FLAGS,
  PlayerEntity,
  runCompare,
  TeamEntity,
  TransferMarketSaleEntity,
} from '@goalxi/database';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cache } from 'cache-manager';
import { createHash } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, MoreThanOrEqual, Repository } from 'typeorm';
import {
  MarketTagDto,
  TransferCompareResDto,
} from './dto/transfer-compare.res.dto';

/**
 * Cache TTLs (transfer-compare-plan.md §7.3). New sales are not pushed to
 * the cache; results simply age out. Comparable sales move slowly (a new
 * one changes a median a little), so a short TTL is enough.
 */
const CACHE_VERSION = 1;
const COMPARE_TTL_MS = 60 * 1000;
const TAG_STATS_TTL_MS = 60 * 1000;
const MARKET_INDEX_TTL_MS = 10 * 60 * 1000;
/** Most auctions the list endpoint will tag in one call. */
const MARKET_TAG_MAX = 100;

const FLAG_NAMES: Array<[number, string]> = [
  [MARKET_SALE_FLAGS.NO_COMPETITION, 'NO_COMPETITION'],
  [MARKET_SALE_FLAGS.AT_START_PRICE, 'AT_START_PRICE'],
  [MARKET_SALE_FLAGS.INJURED, 'INJURED'],
];

/**
 * Transfer compare (docs/design/transfer-compare-plan.md §4, §7.1).
 *
 * The matcher itself lives in `@goalxi/database` (`runCompare`) and is
 * pure; this service only resolves the target, loads the widest candidate
 * set any relaxation level could need, and shapes the response. A sold
 * player's skills at the time of sale are never returned (D5).
 */
@Injectable()
export class TransferCompareService {
  private readonly logger = new Logger(TransferCompareService.name);

  constructor(
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    @InjectRepository(AuctionEntity)
    private readonly auctionRepo: Repository<AuctionEntity>,
    @InjectRepository(PlayerEntity)
    private readonly playerRepo: Repository<PlayerEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(TransferMarketSaleEntity)
    private readonly saleRepo: Repository<TransferMarketSaleEntity>,
  ) {}

  /** `GET /transfer/market-index` (§6, §7.2). */
  async marketIndex(): Promise<MarketIndex> {
    const gameDay = currentGameDay();
    const key = `tc:v${CACHE_VERSION}:index:${gameDay}`;
    const hit = await this.cacheGet<MarketIndex>(key);
    if (hit) return hit;
    const rows = await this.saleRepo.find({
      where: {
        excluded: false,
        gameDay: MoreThanOrEqual(
          gameDay - MARKET_INDEX_RECENT_DAYS - MARKET_INDEX_REFERENCE_DAYS,
        ),
      },
    });
    const value = computeMarketIndex(
      this.withoutSeedInProd(rows) as unknown as Parameters<typeof computeMarketIndex>[0],
      gameDay,
    );
    await this.cacheSet(key, value, MARKET_INDEX_TTL_MS);
    return value;
  }

  /**
   * `GET /transfer/market-tags` (§8, list badge): for every in-flight
   * auction, where its current price sits against comparable sales.
   * One query for all candidates, matching done in memory.
   */
  async marketTags(): Promise<MarketTagDto[]> {
    const auctions = await this.auctionRepo.find({
      where: { status: In([AuctionStatus.ACTIVE, AuctionStatus.SETTLING]) },
      relations: ['player'],
      order: { expiresAt: 'ASC' },
      take: MARKET_TAG_MAX,
    });
    if (auctions.length === 0) return [];
    const gameDay = currentGameDay();

    // Bids move `currentPrice` constantly, so only the comparable-sales
    // stats are cached (per target signature); the tag is derived from the
    // live price on every call.
    type TagStats = Pick<MarketTagDto, 'median' | 'confidence'> & {
      p25: number | null;
      p75: number | null;
    };
    const withPlayer = auctions.filter((a) => a.player);
    const targets = withPlayer.map((a) => this.targetOf(a.player!, gameDay));
    const keys = targets.map((t) => `tc:v${CACHE_VERSION}:tag:${this.signature(t, gameDay)}`);
    const cached = await Promise.all(keys.map((k) => this.cacheGet<TagStats>(k)));

    let pool: TransferMarketSaleEntity[] | null = null;
    const stats: TagStats[] = [];
    for (let i = 0; i < withPlayer.length; i++) {
      const hit = cached[i];
      if (hit) {
        stats.push(hit);
        continue;
      }
      pool ??= this.withoutSeedInProd(
        await this.saleRepo.find({
          where: {
            excluded: false,
            gameDay: MoreThanOrEqual(gameDay - COMPARE_MAX_WINDOW_DAYS),
          },
          order: { gameDay: 'DESC' },
          take: 5000,
        }),
      );
      const result = runCompare(
        targets[i],
        pool as unknown as Parameters<typeof runCompare>[1],
        gameDay,
      );
      const s = result.confidence === 'none' ? null : result.stats;
      const entry: TagStats = {
        median: s?.median ?? null,
        p25: s?.p25 ?? null,
        p75: s?.p75 ?? null,
        confidence: result.confidence,
      };
      stats.push(entry);
      await this.cacheSet(keys[i], entry, TAG_STATS_TTL_MS);
    }

    return withPlayer.map((a, i) => {
      const st = stats[i];
      const tag: MarketTagDto['tag'] =
        st.p25 === null || st.p75 === null
          ? 'unknown'
          : a.currentPrice < st.p25
            ? 'below'
            : a.currentPrice > st.p75
              ? 'above'
              : 'near';
      return { auctionId: a.id, tag, median: st.median, confidence: st.confidence };
    });
  }

  /**
   * Everything the comparison depends on besides the sales themselves
   * (includes the player id, because a player's own past sales are
   * excluded). The key never contains the caller, so one entry serves
   * every viewer of the same player; a change in skills, age or potential
   * produces a new key.
   */
  private signature(target: ReturnType<typeof buildCompareTarget>, gameDay: number): string {
    return createHash('sha1')
      .update(JSON.stringify([target, gameDay]))
      .digest('hex')
      .slice(0, 20);
  }

  /** Cache failures must never fail the request (same policy as the rate limiter). */
  private async cacheGet<T>(key: string): Promise<T | undefined> {
    try {
      return (await this.cache.get<T>(key)) ?? undefined;
    } catch (err) {
      this.logger.debug?.(`transfer-compare cache read failed: ${(err as Error).message}`);
      return undefined;
    }
  }

  private async cacheSet(key: string, value: unknown, ttlMs: number): Promise<void> {
    try {
      await this.cache.set(key, value, ttlMs);
    } catch (err) {
      this.logger.debug?.(`transfer-compare cache write failed: ${(err as Error).message}`);
    }
  }

  private withoutSeedInProd<T extends { flags: number }>(rows: T[]): T[] {
    return process.env.NODE_ENV === 'production'
      ? rows.filter((r) => !(r.flags & MARKET_SALE_FLAGS.SEED))
      : rows;
  }

  private targetOf(player: PlayerEntity, gameDay: number) {
    return buildCompareTarget(
      {
        playerId: player.id,
        createdDay: player.createdDay,
        isGoalkeeper: player.isGoalkeeper,
        currentSkills: player.currentSkills,
        potentialSkills: player.potentialSkills,
        coreSpecialty: player.coreSpecialty,
        coreSpecialtyTier: player.coreSpecialtyTier,
      },
      gameDay,
    );
  }

  async compare(
    userId: string,
    query: { auctionId?: number; playerId?: number },
  ): Promise<TransferCompareResDto> {
    // Authorisation first: the cache is keyed by the player's signature,
    // never by the caller, so it must not be consulted before access is checked.
    const player = await this.resolveTarget(userId, query);
    const gameDay = currentGameDay();
    const target = this.targetOf(player, gameDay);
    const cacheKey = `tc:v${CACHE_VERSION}:cmp:${this.signature(target, gameDay)}`;
    const hit = await this.cacheGet<TransferCompareResDto>(cacheKey);
    if (hit) return hit;

    const candidates = await this.saleRepo.find({
      where: {
        positionGroup: target.positionGroup,
        excluded: false,
        gameDay: MoreThanOrEqual(gameDay - COMPARE_MAX_WINDOW_DAYS),
        ageDays: Between(
          target.ageDays - COMPARE_MAX_AGE_DAYS,
          target.ageDays + COMPARE_MAX_AGE_DAYS,
        ),
      },
      order: { gameDay: 'DESC' },
      take: 2000,
    });
    const usable = this.withoutSeedInProd(candidates);

    const result = runCompare(
      target,
      usable as unknown as Parameters<typeof runCompare>[1],
      gameDay,
    );
    const halfWidth = target.ageGroup === 'youth' ? 2 : 1;

    const salePlayerIds = [
      ...new Set(
        result.sales.map(
          ({ row }) => (row as unknown as TransferMarketSaleEntity).playerId,
        ),
      ),
    ];
    const activePlayers =
      salePlayerIds.length > 0 && typeof this.playerRepo.find === 'function'
        ? await this.playerRepo.find({
            where: { id: In(salePlayerIds) },
            select: ['id'],
          })
        : null;
    const activePlayerIds = activePlayers
      ? new Set(activePlayers.map((p) => p.id))
      : null;

    const response: TransferCompareResDto = {
      target: {
        playerId: target.playerId,
        ageYears: target.ageYears,
        ageDays: target.ageDays - target.ageYears * 77,
        ageGroup: target.ageGroup,
        positionGroup: target.positionGroup,
        potentialLevel: target.potentialLevel,
        topSkills: target.topSkills.map((s) => ({
          key: s.key,
          level: s.level,
          range: [Math.max(0, s.level - halfWidth), Math.min(20, s.level + halfWidth)],
        })),
      },
      level: result.level,
      confidence: result.confidence,
      window: { gameDays: result.windowDays },
      stats: result.stats,
      sales: result.sales.map(({ row, similarity }) => {
        const sale = row as unknown as TransferMarketSaleEntity;
        const ageYears = Math.floor(sale.ageDays / 77);
        return {
          id: sale.id,
          playerId: sale.playerId,
          playerName: sale.playerName,
          seller: { id: sale.sellerTeamId, name: sale.sellerTeamName },
          buyer: { id: sale.buyerTeamId, name: sale.buyerTeamName },
          price: sale.price,
          gameDaysAgo: Math.max(0, gameDay - sale.gameDay),
          season: sale.season,
          ageYears,
          ageDays: sale.ageDays - ageYears * 77,
          position: sale.position ?? null,
          potentialLevel: sale.potentialLevel,
          coreSpecialty: sale.coreSpecialty ?? null,
          coreSpecialtyTier: sale.coreSpecialtyTier ?? null,
          similarity,
          flags: FLAG_NAMES.filter(([bit]) => sale.flags & bit).map(([, n]) => n),
          playerReleased: activePlayerIds
            ? !activePlayerIds.has(sale.playerId)
            : false,
        };
      }),
    };
    await this.cacheSet(cacheKey, response, COMPARE_TTL_MS);
    return response;
  }

  /** An in-flight auction, or one of the caller's own players (§4.1). */
  private async resolveTarget(
    userId: string,
    query: { auctionId?: number; playerId?: number },
  ): Promise<PlayerEntity> {
    if (query.auctionId !== undefined) {
      const auction = await this.auctionRepo.findOne({
        where: {
          id: query.auctionId,
          status: In([AuctionStatus.ACTIVE, AuctionStatus.SETTLING]),
        },
        relations: ['player'],
      });
      if (!auction?.player) throw new NotFoundException('Auction not found');
      return auction.player;
    }
    if (query.playerId !== undefined) {
      const team = await this.teamRepo.findOneBy({ userId: userId as never });
      if (!team) throw new ForbiddenException('User has no team');
      const player = await this.playerRepo.findOneBy({ id: query.playerId });
      if (!player) throw new NotFoundException('Player not found');
      if (player.teamId !== team.id) {
        throw new ForbiddenException('Only your own players can be compared');
      }
      return player;
    }
    throw new BadRequestException('auctionId or playerId is required');
  }
}

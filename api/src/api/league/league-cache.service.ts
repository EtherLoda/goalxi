import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Cache } from 'cache-manager';
import { LeagueBoardMetric } from './dto/league-stats.res.dto';

/**
 * Bump when any cached league DTO changes shape so old Redis entries are
 * bypassed cleanly without flushing the store.
 */
export const LEAGUE_CACHE_VERSION = 4;

export const LEAGUE_CACHE_TTL = {
  PYRAMID_MS: 60 * 60 * 1000, // 1 hour
  OVERVIEW_MS: 3 * 60 * 1000, // 3 minutes
  LIVE_MS: 20 * 1000, // 20 seconds when a match is in progress
  STANDINGS_MS: 3 * 60 * 1000, // 3 minutes
  TEAM_STATUS_MS: 90 * 1000, // 90 seconds
  STATS_MS: 5 * 60 * 1000, // 5 minutes
  PAST_SEASONS_MS: 30 * 60 * 1000, // 30 minutes
  HISTORICAL_MS: 24 * 60 * 60 * 1000, // 24 hours for completed past seasons
  NEWS_MS: 90 * 1000, // 90 seconds
} as const;

const BOARD_METRICS: readonly LeagueBoardMetric[] = [
  'goals',
  'assists',
  'saves',
  'tackles',
  'cards',
];

/**
 * Shared Redis-backed read-through cache for league endpoints.
 *
 * Uses singleflight (`inFlight`) to coalesce concurrent cache misses inside
 * the same API instance and degrades fail-open when Redis is unavailable.
 */
@Injectable()
export class LeagueCacheService {
  private readonly logger = new Logger(LeagueCacheService.name);
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    @Optional()
    @Inject(CACHE_MANAGER)
    private readonly cacheManager?: Cache,
  ) {}

  pyramidKey(): string {
    return `league:v${LEAGUE_CACHE_VERSION}:pyramid`;
  }

  overviewKey(leagueId: number | string, season: number): string {
    return `league:v${LEAGUE_CACHE_VERSION}:overview:${leagueId}:s${season}`;
  }

  fixturesKey(leagueId: number | string, season: number): string {
    return `league:v${LEAGUE_CACHE_VERSION}:fixtures:${leagueId}:s${season}`;
  }

  standingsKey(leagueId: number | string, season: number): string {
    return `league:v${LEAGUE_CACHE_VERSION}:standings:${leagueId}:s${season}`;
  }

  teamStatusKey(leagueId: number | string, season: number): string {
    return `league:v${LEAGUE_CACHE_VERSION}:team-status:${leagueId}:s${season}`;
  }

  statsKey(leagueId: number | string, season: number): string {
    return `league:v${LEAGUE_CACHE_VERSION}:stats:${leagueId}:s${season}`;
  }

  boardKey(
    leagueId: number | string,
    metric: LeagueBoardMetric,
    season: number,
    limit: number,
  ): string {
    return `league:v${LEAGUE_CACHE_VERSION}:board:${leagueId}:${metric}:s${season}:l${limit}`;
  }

  pastSeasonsKey(leagueId: number | string): string {
    return `league:v${LEAGUE_CACHE_VERSION}:seasons:${leagueId}`;
  }

  newsKey(leagueId: number | string, season: number | undefined, limit: number): string {
    return `league:v${LEAGUE_CACHE_VERSION}:news:${leagueId}:s${season ?? 'all'}:l${limit}`;
  }

  async getOrSet<T>(
    key: string,
    ttlMs: number | ((value: T) => number),
    loader: () => Promise<T>,
  ): Promise<T> {
    if (this.cacheManager) {
      try {
        const cached = await this.cacheManager.get<T>(key);
        if (cached !== undefined && cached !== null) {
          return cached;
        }
      } catch (error) {
        this.logger.warn(
          `[LeagueCache] get failed for ${key}, falling back to DB: ${(error as Error).message}`,
        );
      }
    }

    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      return existing;
    }

    const pending = (async () => {
      const value = await loader();
      const ttl = typeof ttlMs === 'function' ? ttlMs(value) : ttlMs;
      if (this.cacheManager && ttl > 0) {
        try {
          await this.cacheManager.set(key, value, ttl);
        } catch (error) {
          this.logger.warn(
            `[LeagueCache] set failed for ${key}: ${(error as Error).message}`,
          );
        }
      }
      return value;
    })();

    this.inFlight.set(key, pending);
    try {
      return await pending;
    } finally {
      this.inFlight.delete(key);
    }
  }

  async invalidatePyramid(): Promise<void> {
    await this.safeDel(this.pyramidKey());
  }

  async invalidateLeagueSeason(
    leagueId: number | string,
    season: number,
  ): Promise<void> {
    const keys = [
      this.overviewKey(leagueId, season),
      this.fixturesKey(leagueId, season),
      this.standingsKey(leagueId, season),
      this.teamStatusKey(leagueId, season),
      this.statsKey(leagueId, season),
      this.pastSeasonsKey(leagueId),
      ...BOARD_METRICS.map((metric) =>
        this.boardKey(leagueId, metric, season, 100),
      ),
    ];

    await Promise.allSettled(keys.map((key) => this.safeDel(key)));
  }

  private async safeDel(key: string): Promise<void> {
    if (!this.cacheManager) return;
    try {
      await this.cacheManager.del(key);
    } catch (error) {
      this.logger.warn(
        `[LeagueCache] del failed for ${key}: ${(error as Error).message}`,
      );
    }
  }
}

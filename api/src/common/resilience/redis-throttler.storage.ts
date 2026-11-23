import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';

/**
 * @nestjs/throttler declares this shape in
 * `throttler-storage-record.interface` but does not re-export it from the
 * package root (v6.7.1). Declaring it structurally keeps the storage
 * assignable to `ThrottlerStorage` without reaching into `dist/`.
 */
interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}
import Redis from 'ioredis';

/**
 * Fixed-window counter + explicit block marker, executed atomically in Redis.
 *
 * KEYS[1] = rl:<throttler>:<hashedKey>
 * ARGV    = now(ms), ttl(ms), limit, blockDuration(ms)
 * returns = { totalHits, timeToExpire(s), isBlocked(0|1), timeToBlockExpire(s) }
 *
 * The block marker lives in a sibling key so that a blocked caller keeps
 * seeing the *remaining block time* instead of a value derived from the
 * window. When a block is set the window key is reset as well, otherwise a
 * caller that blew a 24h window once would stay blocked for 24h.
 */
const INCREMENT_SCRIPT = `
local key = KEYS[1]
local blockKey = key .. ':block'
local now = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local blockDuration = tonumber(ARGV[4])

local blockTtl = redis.call('PTTL', blockKey)
if blockTtl > 0 then
  local blockSeconds = math.ceil(blockTtl / 1000)
  return { limit + 1, blockSeconds, 1, blockSeconds }
end

local count = redis.call('INCR', key)
if count == 1 then
  redis.call('PEXPIRE', key, ttl)
end
local windowTtl = redis.call('PTTL', key)
if windowTtl < 0 then
  redis.call('PEXPIRE', key, ttl)
  windowTtl = ttl
end

if count > limit then
  if blockDuration > 0 then
    redis.call('PSETEX', blockKey, blockDuration, '1')
    redis.call('PSETEX', key, blockDuration, '0')
    local blockSeconds = math.ceil(blockDuration / 1000)
    return { count, blockSeconds, 1, blockSeconds }
  end
  return { count, math.ceil(windowTtl / 1000), 1, 0 }
end

return { count, math.ceil(windowTtl / 1000), 0, 0 }
`;

/**
 * Redis-backed ThrottlerStorage shared by every API replica.
 *
 * Degrade policy (see the P0 resilience plan): rate limiting is a
 * *protection*, not a correctness requirement — if Redis is slow or down the
 * limiter must never fail the request. Every Redis error therefore falls back
 * to an in-process ThrottlerStorageService (per-replica counters, which is
 * still much better than nothing) and logs at most once a minute.
 *
 * The client is deliberately small and defensive:
 *   - commandTimeout: a hung command must not hold a request open;
 *   - enableOfflineQueue: false — when the socket is down we fail instantly
 *     instead of queueing commands that nobody will ever send;
 *   - maxRetriesPerRequest: 1 — no command-level retry storms;
 *   - lazy connect, so a background worker (MODULES_SET=background) only
 *     opens the connection if a throttled request is actually handled.
 */
@Injectable()
export class RedisThrottlerStorage
  implements ThrottlerStorage, OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly memoryFallback = new ThrottlerStorageService();
  private readonly client: Redis;
  private readonly keyPrefix = 'rl';
  private lastWarnAt = 0;

  constructor(configService: ConfigService) {
    this.client = new Redis({
      host: configService.getOrThrow('redis.host', { infer: true }),
      port: configService.getOrThrow('redis.port', { infer: true }),
      password: configService.getOrThrow('redis.password', { infer: true }),
      tls: configService.getOrThrow('redis.tlsEnabled', { infer: true }),
      db: configService.getOrThrow('redis.db', { infer: true }),
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      commandTimeout: 200,
      retryStrategy: (times: number) =>
        Math.min(200 * Math.pow(2, times - 1), 5000),
    });

    this.client.on('error', (err: Error) => {
      // The limiter logs its own degradation in `increment`; keep the raw
      // client error at debug level to avoid doubling every line.
      this.logger.debug?.(`Redis throttler client error: ${err.message}`);
    });
  }

  /**
   * Warm the connection at boot for request-serving processes, so the first
   * throttled requests don't race a still-connecting client and spuriously
   * fall back ("redis not ready (status=connecting)"). Never blocks startup
   * for more than 2s and never fails it: the fallback still covers outages.
   * Background workers keep the lazy behaviour.
   */
  async onModuleInit(): Promise<void> {
    if (process.env.MODULES_SET === 'background') return;
    if (this.client.status !== 'wait') return;
    const connect = this.client.connect().catch(() => undefined);
    await Promise.race([
      connect,
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const redisKey = `${this.keyPrefix}:${throttlerName}:${key}`;

    try {
      if (this.client.status !== 'ready') {
        if (this.client.status === 'wait') {
          void this.client.connect().catch(() => undefined);
        }
        throw new Error(`redis not ready (status=${this.client.status})`);
      }

      const raw = (await this.client.eval(
        INCREMENT_SCRIPT,
        1,
        redisKey,
        Date.now(),
        ttl,
        limit,
        blockDuration,
      )) as unknown as [number, number, number, number];

      return {
        totalHits: Number(raw[0]),
        timeToExpire: Number(raw[1]),
        isBlocked: Number(raw[2]) === 1,
        timeToBlockExpire: Number(raw[3]),
      };
    } catch (error) {
      this.warnDegraded(error);
      return this.memoryFallback.increment(
        key,
        ttl,
        limit,
        blockDuration,
        throttlerName,
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.memoryFallback.onApplicationShutdown();
    try {
      if (this.client.status === 'ready') {
        await this.client.quit();
      } else {
        this.client.disconnect();
      }
    } catch {
      this.client.disconnect();
    }
  }

  private warnDegraded(error: unknown): void {
    const now = Date.now();
    if (now - this.lastWarnAt < 60_000) return;
    this.lastWarnAt = now;
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(
      `[RateLimit] Redis unavailable, falling back to in-process counters: ${message}`,
    );
  }
}

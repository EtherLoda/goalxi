import { Injectable, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { randomUUID } from 'crypto';

export enum NotificationType {
  MATCH_RESULT_WIN = 'MATCH_RESULT_WIN',
  MATCH_RESULT_LOSS = 'MATCH_RESULT_LOSS',
  MATCH_RESULT_DRAW = 'MATCH_RESULT_DRAW',
  PLAYER_SKILL_IMPROVED = 'PLAYER_SKILL_IMPROVED',
  PLAYER_SKILL_DECREASED = 'PLAYER_SKILL_DECREASED',
  PLAYER_INJURED = 'PLAYER_INJURED',
  PLAYER_RECOVERED = 'PLAYER_RECOVERED',
  PLAYER_PURCHASED = 'PLAYER_PURCHASED',
  PLAYER_SOLD = 'PLAYER_SOLD',
  AUCTION_OUTBID = 'AUCTION_OUTBID',
  AUCTION_WON = 'AUCTION_WON',
  AUCTION_LOST = 'AUCTION_LOST',
  LEAGUE_POSITION_CHANGED = 'LEAGUE_POSITION_CHANGED',
  SEASON_STARTED = 'SEASON_STARTED',
  SEASON_ENDED = 'SEASON_ENDED',
  TEAM_INVITATION = 'TEAM_INVITATION',
  SYSTEM_MESSAGE = 'SYSTEM_MESSAGE',
}

export interface NotificationData {
  [key: string]: any;
  matchId?: string;
  playerId?: string | number;
  playerName?: string;
  skillType?: string;
  homeTeamName?: string;
  awayTeamName?: string;
  homeScore?: number;
  awayScore?: number;
  amount?: number;
  auctionId?: string;
}

export interface Notification {
  id: string;
  type: NotificationType;
  messageKey: string;
  data: NotificationData;
  createdAt: number;
  expiresAt?: number;
}

const INBOX_KEY_PREFIX = 'notifications:inbox:';
const MAX_INBOX_SIZE = 100;
const DEDUPE_KEY_PREFIX = 'notifications:dedupe:';
// 30 days: comfortably longer than a season round, short enough that the key
// space stays bounded.
const DEDUPE_TTL_SECONDS = 60 * 60 * 24 * 30;

/**
 * Inbox layout (must match `api/src/api/notification/notification-redis.service.ts`):
 *   - ZSET `<inbox>`: member = notification id, score = createdAt
 *   - HASH `<inbox>:meta`: field = id, value = the notification JSON
 *
 * The API hydrates the list by pulling ids from the ZSET and reading the
 * hash. Storing the JSON as the ZSET member instead (the old behaviour here)
 * makes ZCARD report unread items that the list endpoint cannot render.
 */
const SCRIPT_INBOX_PUT = `
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[1])
redis.call('HSET', KEYS[2], ARGV[1], ARGV[3])
local count = tonumber(redis.call('ZCARD', KEYS[1]))
local max = tonumber(ARGV[4])
if count > max then
  local toRemove = redis.call('ZRANGE', KEYS[1], 0, count - max - 1)
  for i = 1, #toRemove do
    redis.call('ZREM', KEYS[1], toRemove[i])
    redis.call('HDEL', KEYS[2], toRemove[i])
  end
end
return 1
`;

@Injectable()
export class NotificationService {
  private readonly redis: Redis;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    private readonly config: ConfigService,
  ) {
    this.redis = new Redis({
      host: this.config.getOrThrow<string>('REDIS_HOST'),
      port: this.config.getOrThrow<number>('REDIS_PORT'),
      password: this.config.getOrThrow<string>('REDIS_PASSWORD'),
      tls: this.config.get('REDIS_TLS_ENABLED') === 'true' ? {} : undefined,
    });

    // Surface ioredis connection/reconnect errors as logger.error instead
    // of letting them bubble as uncaught exceptions.
    this.redis.on('error', (err: Error) => {
      this.logger.error(
        `[Notification] redis.error message=${err.message}`,
      );
    });
  }

  private getInboxKey(userId: string): string {
    return `${INBOX_KEY_PREFIX}${userId}`;
  }

  private getInboxMetaKey(userId: string): string {
    return `${INBOX_KEY_PREFIX}${userId}:meta`;
  }

  async create(
    userId: string,
    type: NotificationType,
    messageKey: string,
    data: NotificationData = {},
  ): Promise<Notification> {
    return this.createWithTime(userId, type, messageKey, data, Date.now());
  }

  async createWithTime(
    userId: string,
    type: NotificationType,
    messageKey: string,
    data: NotificationData = {},
    timestamp: number,
    opts: { dedupeKey?: string } = {},
  ): Promise<Notification | null> {
    const id = randomUUID();

    // A match can be simulated more than once (crash + BullMQ retry, or a
    // manual re-run while the row is still in progress). Each run used to
    // append another result notification — the player saw two scorelines for
    // the same fixture. The caller supplies a dedupe key for those cases;
    // SET NX makes the second write a no-op within the window.
    if (opts.dedupeKey) {
      const claimed = await this.redis.set(
        `${DEDUPE_KEY_PREFIX}${opts.dedupeKey}`,
        '1',
        'EX',
        DEDUPE_TTL_SECONDS,
        'NX',
      );
      if (claimed === null) {
        this.logger.debug(
          `[Notification] dedupe.skip key=${opts.dedupeKey} type=${type}`,
        );
        return null;
      }
    }

    const notification: Notification = {
      id,
      type,
      messageKey,
      data,
      createdAt: timestamp,
    };

    const inboxKey = this.getInboxKey(userId);
    const json = JSON.stringify(notification);

    try {
      // ZSET(member=id) + meta HASH + 裁剪，一次 Lua 原子完成；score 用传入
      // 时间戳以保持比赛结束时刻的排序。
      await this.redis.eval(
        SCRIPT_INBOX_PUT,
        2,
        inboxKey,
        this.getInboxMetaKey(userId),
        id,
        timestamp.toString(),
        json,
        MAX_INBOX_SIZE.toString(),
      );
    } catch (err) {
      this.logger.error(
        `[Notification] zadd.failed userId=${userId} type=${type} message=${(err as Error).message}`,
      );
      throw err;
    }

    return notification;
  }

  async onModuleDestroy() {
    try {
      await this.redis.quit();
    } catch (err) {
      this.logger.warn(
        `[Notification] redis.quit.failed message=${(err as Error).message}`,
      );
    }
  }
}
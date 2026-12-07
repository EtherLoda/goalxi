import { Injectable, Inject } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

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
  TRANSFER_SOLIDARITY_RECEIVED = 'TRANSFER_SOLIDARITY_RECEIVED',
  AUCTION_OUTBID = 'AUCTION_OUTBID',
  AUCTION_WON = 'AUCTION_WON',
  AUCTION_LOST = 'AUCTION_LOST',
  LEAGUE_POSITION_CHANGED = 'LEAGUE_POSITION_CHANGED',
  SEASON_STARTED = 'SEASON_STARTED',
  SEASON_ENDED = 'SEASON_ENDED',
  TEAM_INVITATION = 'TEAM_INVITATION',
  SYSTEM_MESSAGE = 'SYSTEM_MESSAGE',

  // Stadium notifications
  STADIUM_CONSTRUCTION_COMPLETED = 'STADIUM_CONSTRUCTION_COMPLETED',

  // Youth academy: an unpromoted youth turned 19 and left (D19 revised).
  YOUTH_RETIRED = 'YOUTH_RETIRED',
  // Youth academy: a youth was promoted to the first team (api side).
  YOUTH_PROMOTED = 'YOUTH_PROMOTED',
  // Youth academy: fixture invite sent / accepted (api side).
  YOUTH_FIXTURE_INVITE = 'YOUTH_FIXTURE_INVITE',
  YOUTH_FIXTURE_ACCEPTED = 'YOUTH_FIXTURE_ACCEPTED',
  // Youth academy: weekly rating points / star level settlement.
  ACADEMY_RATING_CHANGED = 'ACADEMY_RATING_CHANGED',

  // Fans: semi-weekly supporter count update (orchestrator fan-settlement).
  FAN_COUNT_CHANGED = 'FAN_COUNT_CHANGED',

  // Finance: weekly sponsorship payout (api finance-settlement).
  SPONSORSHIP_RECEIVED = 'SPONSORSHIP_RECEIVED',

  // Staff: hire/fire (api) and contract renewal/expiry (orchestrator).
  STAFF_HIRED = 'STAFF_HIRED',
  STAFF_FIRED = 'STAFF_FIRED',
  STAFF_RENEWED = 'STAFF_RENEWED',
  STAFF_CONTRACT_EXPIRED = 'STAFF_CONTRACT_EXPIRED',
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

/**
 * Inbox layout (must match `api/src/api/notification/notification-redis.service.ts`):
 *   - ZSET `<inbox>`: member = notification id, score = createdAt
 *   - HASH `<inbox>:meta`: field = id, value = the notification JSON
 *
 * The API reads the list by pulling ids out of the ZSET and hydrating them
 * from the hash. Earlier revisions of this service stored the whole JSON as
 * the ZSET member and never wrote the hash, so every notification produced
 * here was counted as unread but rendered as an empty inbox.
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
    timestamp?: number,
  ): Promise<Notification> {
    const id = require('uuid').v4();
    const createdAt = timestamp || Date.now();

    const notification: Notification = {
      id,
      type,
      messageKey,
      data,
      createdAt,
    };

    const inboxKey = this.getInboxKey(userId);
    const json = JSON.stringify(notification);

    // ZSET + HASH 双写 + 容量裁剪，一次 Lua 完成：单写 JSON member 的旧布局
    // 会让 API 端读不到（它能 ZCARD 计数，却 HMGET 不出内容）。
    await this.redis.eval(
      SCRIPT_INBOX_PUT,
      2,
      inboxKey,
      this.getInboxMetaKey(userId),
      id,
      createdAt.toString(),
      json,
      MAX_INBOX_SIZE.toString(),
    );

    return notification;
  }

  async onModuleDestroy() {
    await this.redis.quit();
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { NotificationMessageKey } from './notification-message-key';

// Notification data type - flexible object for notification payloads
export type NotificationData = Record<string, any>;

/**
 * Catalogue of all supported notification types.
 *
 * Implemented = there is at least one producer that calls
 * `notificationRedis.create()` with this value (grep for
 * `NotificationType\.` in `api/src/api` to find them).
 *
 * Reserved = enum value exists for forward-compatibility, but no
 * producer wires it up yet. The web i18n bundle may or may not
 * have a matching `notification.*` key. A reserved type is
 * perfectly fine to send over the wire — the renderer will fall
 * back to the raw key if a translation is missing — but the
 * receiving player will be confused.
 *
 * Reorganising this list is a non-breaking change (it only adds
 * new string values, never renames or removes).
 */
export enum NotificationType {
  // ---- Implemented ----
  // Transfer: emitted by `AuctionService.placeBid` when a
  // previous bidder gets out-bid.
  AUCTION_OUTBID = 'AUCTION_OUTBID',

  // ---- Reserved (no producer yet) ----
  // Match
  MATCH_RESULT_WIN = 'MATCH_RESULT_WIN',
  MATCH_RESULT_LOSS = 'MATCH_RESULT_LOSS',
  MATCH_RESULT_DRAW = 'MATCH_RESULT_DRAW',

  // Player
  PLAYER_SKILL_IMPROVED = 'PLAYER_SKILL_IMPROVED',
  PLAYER_SKILL_DECREASED = 'PLAYER_SKILL_DECREASED',
  PLAYER_INJURED = 'PLAYER_INJURED',
  PLAYER_RECOVERED = 'PLAYER_RECOVERED',

  // Transfer (additional)
  PLAYER_PURCHASED = 'PLAYER_PURCHASED',
  PLAYER_SOLD = 'PLAYER_SOLD',
  TRANSFER_SOLIDARITY_RECEIVED = 'TRANSFER_SOLIDARITY_RECEIVED',
  AUCTION_WON = 'AUCTION_WON',
  AUCTION_LOST = 'AUCTION_LOST',

  // League
  LEAGUE_POSITION_CHANGED = 'LEAGUE_POSITION_CHANGED',
  SEASON_STARTED = 'SEASON_STARTED',
  SEASON_ENDED = 'SEASON_ENDED',

  // System
  TEAM_INVITATION = 'TEAM_INVITATION',
  SYSTEM_MESSAGE = 'SYSTEM_MESSAGE',

  // Stadium
  STADIUM_CONSTRUCTION_COMPLETED = 'STADIUM_CONSTRUCTION_COMPLETED',

  // Youth academy (orchestrator youth-settlement & api academy fixtures)
  YOUTH_RETIRED = 'YOUTH_RETIRED',
  YOUTH_PROMOTED = 'YOUTH_PROMOTED',
  YOUTH_FIXTURE_INVITE = 'YOUTH_FIXTURE_INVITE',
  YOUTH_FIXTURE_ACCEPTED = 'YOUTH_FIXTURE_ACCEPTED',
  ACADEMY_RATING_CHANGED = 'ACADEMY_RATING_CHANGED',

  // Fans (orchestrator fan-settlement)
  FAN_COUNT_CHANGED = 'FAN_COUNT_CHANGED',

  // Finance (api finance-settlement)
  SPONSORSHIP_RECEIVED = 'SPONSORSHIP_RECEIVED',

  // Staff (api hire/fire + orchestrator contract renewal/expiry)
  STAFF_HIRED = 'STAFF_HIRED',
  STAFF_FIRED = 'STAFF_FIRED',
  STAFF_RENEWED = 'STAFF_RENEWED',
  STAFF_CONTRACT_EXPIRED = 'STAFF_CONTRACT_EXPIRED',

  // Friends
  FRIEND_REQUEST_RECEIVED = 'FRIEND_REQUEST_RECEIVED',
  FRIEND_REQUEST_ACCEPTED = 'FRIEND_REQUEST_ACCEPTED',
}

export interface CreateNotificationParams {
  userId: string;
  type: NotificationType;
  // P2-#22: typed message key. The literal union gives autocomplete
  // on producer side; `(string & {})` in the union keeps admins free
  // to pass novel keys via the global-broadcast endpoint.
  messageKey: NotificationMessageKey;
  data: NotificationData;
  timestamp?: number;
  /**
   * Optional idempotency key. When supplied, a second `create` call with the
   * same key within `DEDUPE_TTL_SECONDS` is a no-op — the settlement pipeline
   * retries a whole match completion after a crash, and without this the
   * manager would get the same scoreline twice.
   */
  dedupeKey?: string;
}

export interface Notification {
  id: string;
  type: NotificationType;
  messageKey: NotificationMessageKey;
  data: NotificationData;
  createdAt: number;
  /**
   * When the manager opened this row. Absent on rows written before the
   * inbox tracked read state — those count as unread, which is also what
   * makes the migration free (no backfill needed).
   */
  readAt?: number | null;
}

const INBOX_KEY_PREFIX = 'notifications:inbox:';
const GLOBAL_PENDING_KEY = 'notifications:global:pending';
const GLOBAL_CURSOR_KEY_PREFIX = 'notifications:global:cursor:';
const GLOBAL_CURSOR_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
// Postfix-#4: cap the pending broadcast ZSET so a chatty admin
// can't make `getGlobalNotificationsSince` blow up, and so the
// cleanup job has a known upper bound to deal with. 1000 fits
// ~3 months of weekly "season started" announcements with room
// to spare; admins who need more should use per-user
// notifications (which already have their own inbox cap).
const MAX_GLOBAL_PENDING_SIZE = 1_000;
// Page size for `getGlobalNotificationsSince` — keep small
// enough to avoid one giant HMGET, large enough to deliver
// typical event bursts in a single poll.
const GLOBAL_POLL_PAGE_SIZE = 200;

// 默认保留最新 100 条通知
const MAX_INBOX_SIZE = 100;

/**
 * Inbox expiry (2026-11-24): read rows go after 14 days, unread after 28.
 * Pruned lazily on every inbox read / unread count, so no cron is needed.
 */
export const INBOX_READ_TTL_MS = 14 * 24 * 3600_000;
export const INBOX_UNREAD_TTL_MS = 28 * 24 * 3600_000;
/** A whole inbox with no new rows for this long is dropped by Redis. */
const INBOX_KEY_TTL_SECONDS = 60 * 24 * 3600;

/** Idempotency keys for `create({ dedupeKey })`; kept in step with the
 *  engine's own dedupe window so both writers behave the same. */
const DEDUPE_KEY_PREFIX = 'notifications:dedupe:';
const DEDUPE_TTL_SECONDS = 60 * 60 * 24 * 30;

// Lua: 原子地把通知写入 ZSET+HASH，并按容量裁剪最旧的（连带 meta 一起删）。
// KEYS[1] = inbox ZSET key
// KEYS[2] = inbox meta HASH key
// ARGV[1] = notification id
// ARGV[2] = createdAt score (ms)
// ARGV[3] = json payload
// ARGV[4] = MAX_INBOX_SIZE
// Returns: 1 always (caller doesn't need the return)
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

// Lua: 过期清理。score = createdAt。
// 早于 unreadCutoff 的一律删；早于 readCutoff 且 meta 里有 readAt 的删。
// 旧布局（member 是整段 JSON）按同样规则处理。
// KEYS[1] = inbox ZSET, KEYS[2] = meta HASH
// ARGV[1] = readCutoff (ms), ARGV[2] = unreadCutoff (ms)
const SCRIPT_INBOX_PRUNE = `
local removed = 0
local members = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', '(' .. ARGV[1], 'WITHSCORES')
local unreadCutoff = tonumber(ARGV[2])
for i = 1, #members, 2 do
  local m = members[i]
  local score = tonumber(members[i + 1])
  local drop = score < unreadCutoff
  if not drop then
    local raw = m
    if string.sub(m, 1, 1) ~= '{' then raw = redis.call('HGET', KEYS[2], m) end
    if raw then
      local ok, obj = pcall(cjson.decode, raw)
      if ok and type(obj) == 'table' and type(obj['readAt']) == 'number' then drop = true end
    else
      drop = true
    end
  end
  if drop then
    redis.call('ZREM', KEYS[1], m)
    if string.sub(m, 1, 1) ~= '{' then redis.call('HDEL', KEYS[2], m) end
    removed = removed + 1
  end
end
return removed
`;

// Lua: 按 id 列表从 ZSET+HASH 原子删除，并返回实际删除的条数。
// KEYS[1] = inbox ZSET key
// KEYS[2] = inbox meta HASH key
// ARGV[1..N] = notification ids
const SCRIPT_INBOX_DELETE = `
local removed = 0
for i = 1, #ARGV do
  if redis.call('ZREM', KEYS[1], ARGV[i]) == 1 then
    redis.call('HDEL', KEYS[2], ARGV[i])
    removed = removed + 1
  end
end
return removed
`;

// Lua: 把全局广播写入 pending ZSET + meta HASH，并按容量裁剪。
// KEYS[1] = pending ZSET key
// KEYS[2] = pending meta HASH key
// ARGV[1] = id, ARGV[2] = score, ARGV[3] = json, ARGV[4] = max size
const SCRIPT_GLOBAL_PUT = `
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

// Lua: 把 legacy（member 是整段 JSON）的收件箱条目改写成新布局。
// KEYS[1] = inbox ZSET key, KEYS[2] = inbox meta HASH key
// ARGV[1] = raw json（旧 member）, ARGV[2] = notification id, ARGV[3] = createdAt score
const SCRIPT_INBOX_MIGRATE = `
redis.call('ZREM', KEYS[1], ARGV[1])
redis.call('ZADD', KEYS[1], ARGV[3], ARGV[2])
redis.call('HSET', KEYS[2], ARGV[2], ARGV[1])
return 1
`;

@Injectable()
export class NotificationRedisService {
  constructor(@Inject('REDIS_AUCTION_CLIENT') private readonly redis: any) {}

  private getInboxKey(userId: string): string {
    return `${INBOX_KEY_PREFIX}${userId}`;
  }

  private getInboxMetaKey(userId: string): string {
    return `${INBOX_KEY_PREFIX}${userId}:meta`;
  }

  private getGlobalCursorKey(userId: string): string {
    return `${GLOBAL_CURSOR_KEY_PREFIX}${userId}`;
  }

  /**
   * 创建个人通知
   */
  async create(params: CreateNotificationParams): Promise<Notification | null> {
    const { userId, type, messageKey, data, timestamp, dedupeKey } = params;
    const id = uuidv4();
    const createdAt = timestamp || Date.now();

    if (dedupeKey) {
      const claimed = await this.redis.set(
        `${DEDUPE_KEY_PREFIX}${dedupeKey}`,
        '1',
        'EX',
        DEDUPE_TTL_SECONDS,
        'NX',
      );
      if (!claimed) return null;
    }

    const notification: Notification = {
      id,
      type,
      messageKey,
      data,
      createdAt,
    };

    // 走 Lua 脚本：ZSET + HASH 双写 + 容量裁剪 原子完成。
    // 解决了 review 里的非原子三步问题（ZADD + ZCARD + ZREMRANGEBYRANK
    // 在并发下会越界或裁错条目），同时把"成员"从整段 JSON 改成纯
    // id，让 markAsRead 不再需要 ZRANGE(0,-1) + JSON.parse 找 ID。
    await this.redis.eval(
      SCRIPT_INBOX_PUT,
      2,
      this.getInboxKey(userId),
      this.getInboxMetaKey(userId),
      id,
      createdAt.toString(),
      JSON.stringify(notification),
      MAX_INBOX_SIZE.toString(),
    );
    // Idle inboxes expire on their own; every new row pushes it out.
    await this.redis
      .pipeline()
      .expire(this.getInboxKey(userId), INBOX_KEY_TTL_SECONDS)
      .expire(this.getInboxMetaKey(userId), INBOX_KEY_TTL_SECONDS)
      .exec()
      .catch(() => undefined);

    return notification;
  }

  /**
   * 创建全局广播
   *
   * 之前同时写 Stream + pending ZSET，但 Stream 的 consumer (readGlobalStream)
   * 实现是 broken 的（fields 当对象取，类型对不上）且全项目零调用方。
   * 简化成只写 pending ZSET + meta HASH，配合 getGlobalNotificationsSince
   * 的 per-user cursor 一起用。
   *
   * Postfix-#4: writes are capped at MAX_GLOBAL_PENDING_SIZE by
   * the same Lua script. Old broadcasts get dropped (ZREMRANGEBYRANK
   * 0 .. over-max) — they were going to be stale by the time any
   * user polled for them anyway.
   */
  async createGlobalBroadcast(
    type: NotificationType,
    messageKey: NotificationMessageKey,
    data: NotificationData,
  ): Promise<string> {
    const id = uuidv4();
    const createdAt = Date.now();

    const notification: Notification = {
      id,
      type,
      messageKey,
      data,
      createdAt,
    };

    await this.redis.eval(
      SCRIPT_GLOBAL_PUT,
      2,
      GLOBAL_PENDING_KEY,
      `${GLOBAL_PENDING_KEY}:meta`,
      id,
      createdAt.toString(),
      JSON.stringify(notification),
      MAX_GLOBAL_PENDING_SIZE.toString(),
    );

    return id;
  }

  /**
   * Drop expired rows (read > 14d, unread > 28d). Best-effort: a failure
   * leaves the rows in place and the inbox still loads.
   */
  async pruneExpired(userId: string, now = Date.now()): Promise<number> {
    try {
      return (await this.redis.eval(
        SCRIPT_INBOX_PRUNE,
        2,
        this.getInboxKey(userId),
        this.getInboxMetaKey(userId),
        String(now - INBOX_READ_TTL_MS),
        String(now - INBOX_UNREAD_TTL_MS),
      )) as number;
    } catch {
      return 0;
    }
  }

  /**
   * 获取用户通知列表（分页）
   * @param userId 用户ID
   * @param page 页码（从1开始）
   * @param limit 每页数量
   */
  async getInbox(
    userId: string,
    page: number = 1,
    limit: number = 20,
  ): Promise<{ items: Notification[]; total: number; unreadCount: number }> {
    await this.pruneExpired(userId);
    const inboxKey = this.getInboxKey(userId);
    const metaKey = this.getInboxMetaKey(userId);

    // pipeline 一次拿两个值，比之前两次 RTT 快
    const pipeline = this.redis.pipeline();
    pipeline.zcard(inboxKey);
    pipeline.zrevrange(inboxKey, (page - 1) * limit, page * limit - 1);
    // Postfix-#2: each ioredis pipeline result is `[error, value]`.
    // The old destructuring assumed `error` was always null, so a
    // zcard failure (e.g. transient connection loss mid-pipeline)
    // would surface as `total = undefined` and the controller would
    // happily serialise `total: NaN` (which JSON encodes as null)
    // and `totalPages: null`. Re-check the error slot here and
    // rethrow so the global exception filter returns a 5xx and the
    // client can retry instead of seeing a silently-empty list.
    const results = (await pipeline.exec()) as Array<[Error | null, unknown]>;
    const [zcardResult, zrevrangeResult] = results;
    if (zcardResult?.[0]) {
      throw zcardResult[0];
    }
    if (zrevrangeResult?.[0]) {
      throw zrevrangeResult[0];
    }
    const total = zcardResult[1] as number;
    const members = (zrevrangeResult[1] as string[]) ?? [];

    if (members.length === 0) {
      return { items: [], total, unreadCount: total };
    }

    // Legacy layout: before the inbox moved to "ZSET member = id, payload in
    // the `<inbox>:meta` HASH", the settlement and simulator services wrote
    // the whole JSON blob as the ZSET member. Those rows are still in Redis.
    // Without this branch they are counted by ZCARD but never hydrated — the
    // inbox then reports "18 unread" with an empty list and cannot be read.
    const ids = members.filter((m) => !m.startsWith('{'));
    const legacyRaw = members.filter((m) => m.startsWith('{'));

    const items: Notification[] = [];

    // 一次性 HGET 全部详情，避开之前 zrange(0,-1) + JSON.parse 比 ID 的 O(N) 浪费
    if (ids.length > 0) {
      const metaValues = (await this.redis.hmget(metaKey, ...ids)) as (
        | string
        | null
      )[];

      for (const raw of metaValues) {
        if (!raw) continue; // meta 缺失（极端 race）就跳过
        try {
          items.push(JSON.parse(raw) as Notification);
        } catch {
          // 损坏的 json 忽略；不应阻塞整页
        }
      }
    }

    const legacy: Notification[] = [];
    for (const raw of legacyRaw) {
      try {
        const parsed = JSON.parse(raw) as Notification;
        if (!parsed?.id || typeof parsed.createdAt !== 'number') continue;
        legacy.push(parsed);
        items.push(parsed);
      } catch {
        // 损坏的 json 忽略；不应阻塞整页
      }
    }

    // 顺手把历史条目改写成新布局，读一次就自愈，不需要单独的迁移脚本。
    if (legacy.length > 0) {
      void this.migrateLegacyMembers(userId, legacy).catch(() => undefined);
    }

    // The ZSET already returns newest-first, so only re-sort when legacy rows
    // were mixed in (they are appended after the hash lookups and would
    // otherwise land at the bottom of the page).
    if (legacy.length > 0) {
      items.sort((a, b) => b.createdAt - a.createdAt);
    }

    // 未读数 = meta 里还没有 readAt 的条数。收件箱上限 100 条，一次
    // HGETALL 就够，比另开一个计数器简单，也不会和 ZSET 漂移。
    const allMeta = (await this.redis.hgetall(metaKey)) as Record<
      string,
      string
    >;
    let unreadCount = 0;
    for (const raw of Object.values(allMeta)) {
      try {
        const entry = JSON.parse(raw) as Notification;
        if (!entry.readAt) unreadCount += 1;
      } catch {
        unreadCount += 1;
      }
    }
    // 旧布局的行还没迁移进 meta 的，单独按未读算上（已在 meta 里的不重复计）
    for (const entry of legacy) {
      if (!allMeta[entry.id] && !entry.readAt) unreadCount += 1;
    }
    return { items, total, unreadCount };
  }

  /**
   * Rewrite a batch of legacy ("member is the JSON blob") inbox rows into the
   * current layout: `ZADD inbox <createdAt> <id>` + `HSET meta <id> <json>`.
   *
   * Best-effort and idempotent — a failure just leaves the row readable via
   * the legacy branch above, so this never blocks the list.
   */
  private async migrateLegacyMembers(
    userId: string,
    entries: Notification[],
  ): Promise<void> {
    const inboxKey = this.getInboxKey(userId);
    const metaKey = this.getInboxMetaKey(userId);
    for (const entry of entries) {
      try {
        await this.redis.eval(
          SCRIPT_INBOX_MIGRATE,
          2,
          inboxKey,
          metaKey,
          JSON.stringify(entry),
          entry.id,
          entry.createdAt.toString(),
        );
      } catch {
        return;
      }
    }
  }

  /**
   * 获取未读通知数（meta 里没有 readAt 的条数）
   */
  async getUnreadCount(userId: string): Promise<number> {
    await this.pruneExpired(userId);
    const metaKey = this.getInboxMetaKey(userId);
    const allMeta = (await this.redis.hgetall(metaKey)) as Record<
      string,
      string
    >;
    let unread = 0;
    for (const raw of Object.values(allMeta)) {
      try {
        const entry = JSON.parse(raw) as Notification;
        if (!entry.readAt) unread += 1;
      } catch {
        unread += 1;
      }
    }
    return unread;
  }

  /**
   * 标记通知为已读（写 readAt，不删除）。
   * @param userId 用户ID
   * @param notificationIds 为空时把整个收件箱标为已读
   * @returns 实际改动的条数
   */
  async markAsRead(
    userId: string,
    notificationIds?: string[],
  ): Promise<number> {
    const metaKey = this.getInboxMetaKey(userId);
    const allMeta = (await this.redis.hgetall(metaKey)) as Record<
      string,
      string
    >;
    const only = notificationIds?.length
      ? new Set(notificationIds)
      : null; // null = 所有未读
    const now = Date.now();
    const updates: string[] = [];
    let marked = 0;

    for (const [id, raw] of Object.entries(allMeta)) {
      if (only && !only.has(id)) continue;
      let entry: Notification;
      try {
        entry = JSON.parse(raw) as Notification;
      } catch {
        continue;
      }
      if (entry.readAt) continue; // 幂等：已读的不再改时间
      entry.readAt = now;
      updates.push(id, JSON.stringify(entry));
      marked += 1;
    }

    if (updates.length > 0) {
      await this.redis.hset(metaKey, ...updates);
    }
    return marked;
  }

  /**
   * 全部标为已读（保留条目，只写 readAt）
   */
  async markAllAsRead(userId: string): Promise<number> {
    return this.markAsRead(userId);
  }

  /**
   * 清空收件箱（真删除，仅 DELETE /notifications 使用）
   */
  async deleteRead(userId: string): Promise<number> {
    const inboxKey = this.getInboxKey(userId);
    const metaKey = this.getInboxMetaKey(userId);
    const count = await this.redis.zcard(inboxKey);
    // 同时清 meta，避免 ZSET 清掉后 HASH 留垃圾占用内存
    await this.redis.del(inboxKey, metaKey);
    return count;
  }

  /**
   * 获取用户自指定时间后的新全局通知
   *
   * 支持两种调用模式：
   *  1. 客户端轮询（不传 `since`）：用 server 端 per-user cursor，读取后
   *     更新 cursor。这样客户端不用记 lastId / since，重复拉不会拿到
   *     同样的广播。
   *  2. 显式回放（传 `since`）：跳过 cursor，按客户端给定的时间戳过滤。
   *     不会更新 cursor —— 因为这是显式重放，不应推进服务端状态。
   *
   * 注意：相同的 createdAt（毫秒）理论上会撞，但 createGlobalBroadcast
   * 由管理员触发，1ms 内连发两条的概率可忽略；如果撞了，客户端会拿到
   * 重复条目（id 不同），目前不做去重。
   *
   * Postfix-#4: the read path is paged by GLOBAL_POLL_PAGE_SIZE so
   * a single poll can drain the entire backlog (up to
   * MAX_GLOBAL_PENDING_SIZE) without silent drops. The cursor
   * advances only after the LAST page, so an admin that
   * publishes 800 broadcasts and the user polls once still gets
   * all 800.
   *
   * @param userId 用户ID
   * @param since 时间戳（毫秒）。不传则用 server cursor（首调用默认 0）。
   */
  async getGlobalNotificationsSince(
    userId: string,
    since: number,
  ): Promise<Notification[]> {
    const cursorKey = this.getGlobalCursorKey(userId);
    const explicitSince = since > 0;
    const metaKey = `${GLOBAL_PENDING_KEY}:meta`;

    let effectiveSince: number;
    if (explicitSince) {
      effectiveSince = since;
    } else {
      const stored = (await this.redis.get(cursorKey)) as string | null;
      effectiveSince = stored ? parseInt(stored, 10) : 0;
    }

    // Drain in pages so a backlog > GLOBAL_POLL_PAGE_SIZE (e.g.
    // an admin spamming the broadcast button) doesn't cause us
    // to advance the cursor past unread entries.
    const items: Notification[] = [];
    let pageStart = effectiveSince;
    let maxScore = effectiveSince;

    // Bound the loop with a safety counter — ZRANGEBYSCORE
    // shouldn't return more than MAX_GLOBAL_PENDING_SIZE entries,
    // and each page is GLOBAL_POLL_PAGE_SIZE, so this is
    // (MAX/PAGE) iterations max. Pick a generous cap that still
    // defends against a runaway script.
    const MAX_PAGES =
      Math.ceil(MAX_GLOBAL_PENDING_SIZE / GLOBAL_POLL_PAGE_SIZE) + 1;

    for (let i = 0; i < MAX_PAGES; i++) {
      const idList = (await this.redis.zrangebyscore(
        GLOBAL_PENDING_KEY,
        pageStart,
        '+inf',
        'LIMIT',
        0,
        GLOBAL_POLL_PAGE_SIZE,
      )) as string[];

      if (!idList || idList.length === 0) {
        break;
      }

      const metaValues = (await this.redis.hmget(metaKey, ...idList)) as (
        | string
        | null
      )[];

      let lastIdScore = pageStart;
      for (const raw of metaValues) {
        if (!raw) continue;
        try {
          const n = JSON.parse(raw) as Notification;
          if (n.createdAt > maxScore) maxScore = n.createdAt;
          if (n.createdAt > lastIdScore) lastIdScore = n.createdAt;
          items.push(n);
        } catch {
          // ignore corrupted entry
        }
      }

      // Stop if the page wasn't full — no more rows.
      if (idList.length < GLOBAL_POLL_PAGE_SIZE) {
        break;
      }
      // Otherwise advance the start to past the last seen id
      // so the next page picks up where we left off.
      pageStart = lastIdScore;
      // Use a tiny epsilon-less strict greater-than next time
      // by bumping by 1ms; collisions on the same ms are
      // handled by the limit + dedup-on-id semantics (each id
      // is unique, so re-reading the same ms is harmless).
      pageStart = lastIdScore + 1;
    }

    // 仅在"非显式回放"路径上推进 cursor，避免覆盖客户端的显式 since
    if (!explicitSince && items.length > 0) {
      await this.redis.set(
        cursorKey,
        maxScore.toString(),
        'EX',
        GLOBAL_CURSOR_TTL_SECONDS,
      );
    }

    return items;
  }

  /**
   * 清理过期的 pending 通知
   * 定时任务调用，删除指定时间之前的全局通知。
   *
   * NOTE: 当前没有 cron 触发它，调用方需自行接入 scheduler（P2 跟进）。
   */
  async cleanupExpiredGlobalNotifications(
    beforeTimestamp: number,
  ): Promise<number> {
    // 同步删 meta，否则 HASH 永远只增不减
    const idList = (await this.redis.zrangebyscore(
      GLOBAL_PENDING_KEY,
      '-inf',
      beforeTimestamp,
    )) as string[];
    if (idList.length > 0) {
      await this.redis.hdel(`${GLOBAL_PENDING_KEY}:meta`, ...idList);
    }
    const removed = await this.redis.zremrangebyscore(
      GLOBAL_PENDING_KEY,
      '-inf',
      beforeTimestamp,
    );
    return removed;
  }
}

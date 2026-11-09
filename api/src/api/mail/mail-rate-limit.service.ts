import { ErrorCode } from '@/constants/error-code.constant';
import { Uuid } from '@goalxi/database';
import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { MAIL_RATE_LIMIT } from './mail.constants';

const CONSUME_SCRIPT = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local amount = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
if current + amount > limit then
  return -1
end
local next = redis.call('INCRBY', KEYS[1], amount)
if next == amount then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return next
`;

const DAY_SECONDS = 90_000;

@Injectable()
export class MailRateLimitService {
  private readonly logger = new Logger(MailRateLimitService.name);

  constructor(@Inject('REDIS_AUCTION_CLIENT') private readonly redis: any) {}

  async assertNewThread(userId: Uuid, recipientId: Uuid): Promise<void> {
    await this.assertAllowed(
      this.pairKey(userId, recipientId),
      MAIL_RATE_LIMIT.PAIR_PER_DAY,
    );
    await this.assertAllowed(
      `mail:rl:thread:${this.today()}:${userId}`,
      MAIL_RATE_LIMIT.NEW_THREAD_PER_DAY,
    );
  }

  async assertMessage(userId: Uuid, recipientId: Uuid): Promise<void> {
    await this.assertAllowed(
      this.pairKey(userId, recipientId),
      MAIL_RATE_LIMIT.PAIR_PER_DAY,
    );
    await this.assertAllowed(
      `mail:rl:message:${this.today()}:${userId}`,
      MAIL_RATE_LIMIT.MESSAGE_PER_DAY,
    );
  }

  async assertSystem(adminId: Uuid, recipientCount: number): Promise<void> {
    await this.assertAllowed(
      `mail:rl:system:${this.today()}:${adminId}`,
      MAIL_RATE_LIMIT.SYSTEM_RECIPIENTS_PER_DAY,
      recipientCount,
    );
  }

  private async assertAllowed(
    key: string,
    limit: number,
    amount = 1,
  ): Promise<void> {
    try {
      const result = await this.redis.eval(
        CONSUME_SCRIPT,
        1,
        key,
        DAY_SECONDS,
        amount,
        limit,
      );

      if (Number(result) < 0) {
        throw new HttpException(
          { errorCode: ErrorCode.M008 },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      // Mail must not become unavailable because Redis is down. The
      // database remains the source of truth; only throttling is lost.
      this.logger.warn(
        `Mail rate limit check failed open: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private pairKey(userId: Uuid, recipientId: Uuid): string {
    const pair = [userId, recipientId].sort().join(':');
    return `mail:rl:pair:${this.today()}:${pair}`;
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }
}

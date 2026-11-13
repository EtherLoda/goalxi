import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { RedisThrottlerStorage } from './redis-throttler.storage';

jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const RedisMock = Redis as unknown as jest.Mock;

const configValues: Record<string, unknown> = {
  'redis.host': '127.0.0.1',
  'redis.port': 6379,
  'redis.password': undefined,
  'redis.tlsEnabled': undefined,
  'redis.db': 0,
};

const configService = {
  getOrThrow: (key: string) => configValues[key],
} as unknown as ConfigService;

describe('RedisThrottlerStorage', () => {
  let client: {
    status: string;
    eval: jest.Mock;
    on: jest.Mock;
    connect: jest.Mock;
    quit: jest.Mock;
    disconnect: jest.Mock;
  };

  beforeEach(() => {
    client = {
      status: 'ready',
      eval: jest.fn(),
      on: jest.fn(),
      connect: jest.fn().mockResolvedValue(undefined),
      quit: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn(),
    };
    RedisMock.mockImplementation(() => client);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('maps the atomic Lua result to a ThrottlerStorageRecord', async () => {
    client.eval.mockResolvedValue([3, 59, 1, 30]);
    const storage = new RedisThrottlerStorage(configService);

    const record = await storage.increment('abc', 60_000, 100, 30_000, 'short');

    expect(client.eval).toHaveBeenCalledWith(
      expect.any(String),
      1,
      'rl:short:abc',
      expect.any(Number),
      60_000,
      100,
      30_000,
    );
    expect(record).toEqual({
      totalHits: 3,
      timeToExpire: 59,
      isBlocked: true,
      timeToBlockExpire: 30,
    });

    await storage.onApplicationShutdown();
  });

  it('falls back to in-process counters when Redis is not connected', async () => {
    client.status = 'wait';
    const storage = new RedisThrottlerStorage(configService);

    const record = await storage.increment('abc', 60_000, 100, 30_000, 'short');

    // It asks the client to connect in the background, but never waits.
    expect(client.connect).toHaveBeenCalledTimes(1);
    expect(client.eval).not.toHaveBeenCalled();
    expect(record.totalHits).toBe(1);
    expect(record.isBlocked).toBe(false);

    await storage.onApplicationShutdown();
  });

  it('falls back when the command errors (timeout / dropped connection)', async () => {
    client.eval.mockRejectedValue(new Error('Command timed out'));
    const storage = new RedisThrottlerStorage(configService);

    const record = await storage.increment('abc', 60_000, 100, 30_000, 'short');

    expect(record.totalHits).toBe(1);
    expect(record.isBlocked).toBe(false);

    await storage.onApplicationShutdown();
  });

  it('still enforces the limit while degraded', async () => {
    client.status = 'end';
    const storage = new RedisThrottlerStorage(configService);

    const first = await storage.increment('degraded', 60_000, 1, 30_000, 'short');
    const second = await storage.increment('degraded', 60_000, 1, 30_000, 'short');

    expect(first.isBlocked).toBe(false);
    expect(second.isBlocked).toBe(true);

    await storage.onApplicationShutdown();
  });
});

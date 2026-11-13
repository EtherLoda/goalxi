import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AppThrottlerGuard } from './app-throttler.guard';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { ResilienceModule } from './resilience.module';

jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    status: 'wait',
    connect: jest.fn().mockRejectedValue(new Error('no redis in tests')),
    on: jest.fn(),
    quit: jest.fn(),
    disconnect: jest.fn(),
    eval: jest.fn(),
  })),
}));

describe('ResilienceModule wiring', () => {
  it('resolves the throttler guard against the Redis-backed storage', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              redis: {
                host: '127.0.0.1',
                port: 6379,
                // Mirrors prod config: `redis.password` is read with
                // getOrThrow, so it must be present in the config object.
                password: 'test-secret',
                tlsEnabled: false,
                db: 0,
              },
            }),
          ],
        }),
        ResilienceModule,
      ],
    }).compile();

    expect(moduleRef.get(AppThrottlerGuard)).toBeInstanceOf(AppThrottlerGuard);
    expect(moduleRef.get(RedisThrottlerStorage)).toBeInstanceOf(
      RedisThrottlerStorage,
    );

    await moduleRef.close();
  });
});

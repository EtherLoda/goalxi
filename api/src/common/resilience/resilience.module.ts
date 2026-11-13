import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import {
  ThrottlerModule,
  ThrottlerModuleOptions,
} from '@nestjs/throttler';
import { AppThrottlerGuard } from './app-throttler.guard';
import { RedisThrottlerStorage } from './redis-throttler.storage';

/** `process.env` positive integer with a default, for limit tuning without a redeploy. */
function envInt(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Owns the shared throttle storage so that the dynamic ThrottlerModule (and
 * its async factory) can inject it: a dynamically loaded module cannot see
 * providers declared in its parent module.
 */
@Module({
  providers: [RedisThrottlerStorage],
  exports: [RedisThrottlerStorage],
})
export class ResilienceStoreModule {}

/**
 * Rate limiting for the whole API (P0).
 *
 * Two windows, both per tracker (default: client IP):
 *   - `short`: burst protection, 100 req/min
 *   - `long`: sustained protection, 1000 req/h
 * Route-level overrides use `@Throttle({ short: {...}, long: {...} })` from
 * `@nestjs/throttler` — the keys below must match the throttler names.
 *
 * Thresholds come from the environment with sane defaults so ops can tighten
 * a window during an incident without a code change.
 */
@Module({
  imports: [
    ConfigModule,
    ResilienceStoreModule,
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule, ResilienceStoreModule],
      inject: [RedisThrottlerStorage],
      useFactory: (storage: RedisThrottlerStorage): ThrottlerModuleOptions => ({
        storage,
        // Escape hatch for local load tests / e2e that hammer the API.
        skipIf: () => process.env.RATE_LIMIT_ENABLED === 'false',
        throttlers: [
          {
            name: 'short',
            ttl: envInt('RATE_LIMIT_PER_MINUTE_TTL_MS', 60_000),
            limit: envInt('RATE_LIMIT_PER_MINUTE', 100),
            blockDuration: envInt('RATE_LIMIT_BLOCK_MS', 30_000),
          },
          {
            name: 'long',
            ttl: envInt('RATE_LIMIT_PER_HOUR_TTL_MS', 3_600_000),
            limit: envInt('RATE_LIMIT_PER_HOUR', 1000),
            blockDuration: envInt('RATE_LIMIT_BLOCK_MS', 30_000),
          },
        ],
      }),
    }),
  ],
  providers: [AppThrottlerGuard],
  exports: [AppThrottlerGuard],
})
export class ResilienceModule {}

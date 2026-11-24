import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  currentGameDay,
  GAME_SETTINGS,
  MARKET_SALE_FLAGS,
  MARKET_SALE_RETENTION_DAYS,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

/** Rows deleted per statement, so one run never holds a long lock. */
export const RETENTION_BATCH_SIZE = 5000;
/** Safety stop: at most this many batches per run (the rest waits a day). */
export const RETENTION_MAX_BATCHES = 200;

/**
 * Deletes transfer-compare snapshots older than 3 seasons
 * (transfer-compare-plan.md §3.4). Excluded rows follow the same rule.
 * Seed rows are left alone — they are cleaned with `market:seed --clear`.
 *
 * Only the snapshot goes: `transfer_transaction` / `player_transaction`
 * keep the permanent record of every sale.
 */
@Injectable()
export class MarketSaleRetentionSchedulerService {
  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  // Daily 04:30, outside the settlement ticks.
  @Cron('0 30 4 * * *', { timeZone: GAME_SETTINGS.CRON_TIME_ZONE })
  @CronLocked('maintenance.market-sale.retention', { ttlMs: 30 * 60_000 })
  async purgeExpired(): Promise<number> {
    const cutoff = currentGameDay() - MARKET_SALE_RETENTION_DAYS;
    let total = 0;
    for (let batch = 0; batch < RETENTION_MAX_BATCHES; batch++) {
      const deleted: unknown[] = await this.dataSource.query(
        `DELETE FROM transfer_market_sale
          WHERE id IN (
            SELECT id FROM transfer_market_sale
             WHERE game_day < $1 AND (flags & $2) = 0
             LIMIT $3
          )
          RETURNING id`,
        [cutoff, MARKET_SALE_FLAGS.SEED, RETENTION_BATCH_SIZE],
      );
      // pg returns [rows, count] for DELETE … RETURNING via TypeORM on some
      // drivers; normalise to a row count.
      const n = Array.isArray(deleted[0]) ? (deleted[0] as unknown[]).length : deleted.length;
      total += n;
      if (n < RETENTION_BATCH_SIZE) break;
    }
    if (total > 0) {
      this.logger.info(
        `[MarketSaleRetention] Deleted ${total} snapshots older than game day ${cutoff}`,
      );
    }
    return total;
  }
}

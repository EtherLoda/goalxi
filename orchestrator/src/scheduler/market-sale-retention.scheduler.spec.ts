import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import {
  currentGameDay,
  MARKET_SALE_FLAGS,
  MARKET_SALE_RETENTION_DAYS,
} from '@goalxi/database';
import {
  MarketSaleRetentionSchedulerService,
  RETENTION_BATCH_SIZE,
  RETENTION_MAX_BATCHES,
} from './market-sale-retention.scheduler';
import { CronLockService } from '../common/cron-lock/cron-lock.service';
import { LOGGER_SERVICE_PROVIDER } from '../test-utils/test-logger';

describe('MarketSaleRetentionSchedulerService', () => {
  let service: MarketSaleRetentionSchedulerService;
  const dataSource = { query: jest.fn() };
  const cronLock = {
    run: jest.fn(async (_name: string, handler: () => Promise<unknown>) => ({
      executed: true,
      result: await handler(),
    })),
  };
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LOGGER_SERVICE_PROVIDER,
        MarketSaleRetentionSchedulerService,
        { provide: DataSource, useValue: dataSource },
        { provide: CronLockService, useValue: cronLock },
      ],
    }).compile();
    service = module.get(MarketSaleRetentionSchedulerService);
  });

  it('keeps three seasons (231 game days)', () => {
    expect(MARKET_SALE_RETENTION_DAYS).toBe(231);
  });

  it('deletes rows older than the cutoff and spares seed rows', async () => {
    dataSource.query.mockResolvedValueOnce(rows(3));
    await service.purgeExpired();
    const [sql, params] = dataSource.query.mock.calls[0];
    expect(sql).toMatch(/DELETE FROM transfer_market_sale/);
    expect(sql).toMatch(/game_day < \$1/);
    expect(sql).toMatch(/\(flags & \$2\) = 0/);
    expect(params[0]).toBe(currentGameDay() - MARKET_SALE_RETENTION_DAYS);
    expect(params[1]).toBe(MARKET_SALE_FLAGS.SEED);
    expect(params[2]).toBe(RETENTION_BATCH_SIZE);
  });

  it('keeps deleting full batches until a short one', async () => {
    dataSource.query
      .mockResolvedValueOnce(rows(RETENTION_BATCH_SIZE))
      .mockResolvedValueOnce(rows(RETENTION_BATCH_SIZE))
      .mockResolvedValueOnce(rows(10));
    expect(await service.purgeExpired()).toBe(2 * RETENTION_BATCH_SIZE + 10);
    expect(dataSource.query).toHaveBeenCalledTimes(3);
  });

  it('stops after the per-run batch cap', async () => {
    dataSource.query.mockResolvedValue(rows(RETENTION_BATCH_SIZE));
    await service.purgeExpired();
    expect(dataSource.query).toHaveBeenCalledTimes(RETENTION_MAX_BATCHES);
  });

  it('accepts the [rows, count] shape some drivers return', async () => {
    dataSource.query.mockResolvedValueOnce([rows(4), 4]);
    expect(await service.purgeExpired()).toBe(4);
  });
});

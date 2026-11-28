import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { LEAGUE_CACHE_VERSION, LeagueCacheService } from './league-cache.service';

describe('LeagueCacheService', () => {
  let service: LeagueCacheService;
  let cacheGet: jest.Mock;
  let cacheSet: jest.Mock;
  let cacheDel: jest.Mock;

  const loggerWarnSpy = jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);

  beforeEach(async () => {
    cacheGet = jest.fn();
    cacheSet = jest.fn().mockResolvedValue(undefined);
    cacheDel = jest.fn().mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LeagueCacheService,
        {
          provide: CACHE_MANAGER,
          useValue: { get: cacheGet, set: cacheSet, del: cacheDel },
        },
      ],
    }).compile();

    service = module.get<LeagueCacheService>(LeagueCacheService);
    loggerWarnSpy.mockClear();
  });

  afterAll(() => {
    loggerWarnSpy.mockRestore();
  });

  it('returns cached value on hit without invoking loader', async () => {
    cacheGet.mockResolvedValueOnce({ name: 'Premier' });
    const loader = jest.fn();

    const result = await service.getOrSet('k:hit', 60_000, loader);

    expect(result).toEqual({ name: 'Premier' });
    expect(loader).not.toHaveBeenCalled();
    expect(cacheSet).not.toHaveBeenCalled();
  });

  it('loads, stores with dynamic ttl, and returns value on cache miss', async () => {
    cacheGet.mockResolvedValueOnce(undefined);
    const loader = jest.fn().mockResolvedValue({ hasLiveMatch: true });

    const result = await service.getOrSet<{ hasLiveMatch: boolean }>(
      'k:miss',
      (val) => (val.hasLiveMatch ? 20_000 : 180_000),
      loader,
    );

    expect(result).toEqual({ hasLiveMatch: true });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cacheSet).toHaveBeenCalledWith(
      'k:miss',
      { hasLiveMatch: true },
      20_000,
    );
  });

  it('deduplicates concurrent cache misses with singleflight', async () => {
    cacheGet.mockResolvedValue(undefined);
    let resolveLoader!: (value: string) => void;
    const loader = jest.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveLoader = resolve;
        }),
    );

    const p1 = service.getOrSet('k:sf', 60_000, loader);
    const p2 = service.getOrSet('k:sf', 60_000, loader);

    // Allow microtasks for cacheGet to settle and enter loader
    await new Promise((r) => setTimeout(r, 0));
    expect(loader).toHaveBeenCalledTimes(1);

    resolveLoader('fresh-payload');
    await expect(Promise.all([p1, p2])).resolves.toEqual([
      'fresh-payload',
      'fresh-payload',
    ]);
  });

  it('degrades fail-open when Redis get or set throws', async () => {
    cacheGet.mockRejectedValueOnce(new Error('Redis timeout'));
    cacheSet.mockRejectedValueOnce(new Error('Redis read-only'));
    const loader = jest.fn().mockResolvedValue({ ok: true });

    const result = await service.getOrSet('k:err', 60_000, loader);

    expect(result).toEqual({ ok: true });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(loggerWarnSpy).toHaveBeenCalled();
  });

  it('invalidates pyramid and all league season keys', async () => {
    await service.invalidatePyramid();
    expect(cacheDel).toHaveBeenCalledWith(
      `league:v${LEAGUE_CACHE_VERSION}:pyramid`,
    );

    cacheDel.mockClear();
    await service.invalidateLeagueSeason('league-1', 3);

    expect(cacheDel).toHaveBeenCalledWith(service.overviewKey('league-1', 3));
    expect(cacheDel).toHaveBeenCalledWith(service.fixturesKey('league-1', 3));
    expect(cacheDel).toHaveBeenCalledWith(service.standingsKey('league-1', 3));
    expect(cacheDel).toHaveBeenCalledWith(service.teamStatusKey('league-1', 3));
    expect(cacheDel).toHaveBeenCalledWith(service.statsKey('league-1', 3));
    expect(cacheDel).toHaveBeenCalledWith(service.pastSeasonsKey('league-1'));
    expect(cacheDel).toHaveBeenCalledWith(
      service.boardKey('league-1', 'goals', 3, 100),
    );
    expect(cacheDel).toHaveBeenCalledWith(
      service.boardKey('league-1', 'cards', 3, 100),
    );
  });
});

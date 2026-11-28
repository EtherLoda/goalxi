import { TransferTransactionStatus } from '@goalxi/database';
import { NewsService } from './news.service';

describe('NewsService (SQL pushdown & Redis cache)', () => {
  const recentDate = (hoursAgo: number) =>
    new Date(Date.now() - hoursAgo * 3600_000);

  function buildService(options?: {
    transfers?: any[];
    teams?: any[];
    seasonResults?: any[];
    cacheGet?: jest.Mock;
    cacheSet?: jest.Mock;
  }) {
    const transferTxRepo = {
      find: jest.fn().mockResolvedValue(options?.transfers ?? []),
    };
    const teamRepo = {
      find: jest
        .fn()
        .mockResolvedValueOnce(options?.teams ?? [{ id: 't-1', name: 'Alpha' }])
        .mockResolvedValueOnce([]),
    };
    const seasonResultRepo = {
      find: jest.fn().mockResolvedValue(options?.seasonResults ?? []),
    };
    const cacheManager = options?.cacheGet
      ? {
          get: options.cacheGet,
          set: options.cacheSet ?? jest.fn().mockResolvedValue(undefined),
        }
      : undefined;

    const service = new NewsService(
      transferTxRepo as any,
      teamRepo as any,
      seasonResultRepo as any,
      cacheManager as any,
    );

    return {
      service,
      transferTxRepo,
      teamRepo,
      seasonResultRepo,
      cacheGet: options?.cacheGet,
      cacheSet: options?.cacheSet,
    };
  }

  it('pushes cutoff date and season filter down to TypeORM queries', async () => {
    const { service, transferTxRepo, teamRepo, seasonResultRepo } =
      buildService({
        transfers: [
          {
            id: 'tx-1',
            playerId: 7,
            amount: 100_000,
            season: 3,
            type: 'BUYOUT',
            status: TransferTransactionStatus.COMPLETED,
            settledAt: recentDate(2),
            createdAt: recentDate(2),
            player: { id: 7, name: 'Lin' },
            fromTeam: { id: 't-1', name: 'Alpha' },
            toTeam: { id: 't-2', name: 'Beta' },
          },
        ],
      });

    const result = await service.getLeagueNews('league-1', 3, 10);

    expect(result.items).toHaveLength(1);
    expect(transferTxRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.arrayContaining([
          expect.objectContaining({
            season: 3,
            settledAt: expect.objectContaining({ _type: 'moreThanOrEqual' }),
          }),
        ]),
      }),
    );
    expect(teamRepo.find).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          leagueId: 'league-1',
          managerSince: expect.objectContaining({ _type: 'moreThanOrEqual' }),
        }),
      }),
    );
    expect(seasonResultRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          season: 2,
          createdAt: expect.objectContaining({ _type: 'moreThanOrEqual' }),
        }),
      }),
    );
  });

  it('serves cached payload on hit and falls back fail-open on Redis error', async () => {
    const cacheGet = jest
      .fn()
      .mockResolvedValueOnce({ items: [{ id: 'cached' }], total: 1 })
      .mockRejectedValueOnce(new Error('Redis down'));
    const cacheSet = jest.fn().mockResolvedValue(undefined);

    const { service, teamRepo } = buildService({
      cacheGet,
      cacheSet,
      transfers: [],
    });

    const hit = await service.getLeagueNews('league-1', 3, 10);
    expect(hit).toEqual({ items: [{ id: 'cached' }], total: 1 });
    expect(teamRepo.find).not.toHaveBeenCalled();

    const fallback = await service.getLeagueNews('league-1', 3, 10);
    expect(fallback).toEqual({ items: [], total: 0 });
    expect(teamRepo.find).toHaveBeenCalled();
    expect(cacheSet).toHaveBeenCalledWith(
      'league:v1:news:league-1:s3:l10',
      { items: [], total: 0 },
      90_000,
    );
  });
});

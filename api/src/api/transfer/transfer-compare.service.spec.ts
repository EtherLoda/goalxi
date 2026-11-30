import {
  AuctionEntity,
  AuctionStatus,
  currentGameDay,
  MARKET_SALE_FLAGS,
  PlayerEntity,
  TeamEntity,
  TransferMarketSaleEntity,
} from '@goalxi/database';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TransferCompareService } from './transfer-compare.service';

/**
 * TransferCompareService: target resolution (who may compare what), the
 * cache contract (authorise first, degrade on cache failure, tags use the
 * live price) and the D5 rule that sold players' skills never leave the API.
 * Matching itself is covered by libs/database transfer-compare.spec.ts.
 */
describe('TransferCompareService', () => {
  const Y = 77;
  const TODAY = currentGameDay();
  const MY_TEAM = 'my-team';
  const USER = 'user-1';

  const skills = {
    physical: { pace: 9.4, strength: 6 },
    technical: { finishing: 5, passing: 11.6, dribbling: 10.2, defending: 4 },
    mental: { positioning: 7, composure: 10.1 },
    setPieces: { freeKicks: 19, penalties: 19 },
  };
  const potentialSkills = {
    physical: { pace: 13, strength: 8 },
    technical: { finishing: 7, passing: 13, dribbling: 13, defending: 6 },
    mental: { positioning: 9, composure: 13 },
    setPieces: { freeKicks: 20, penalties: 20 },
  };

  const player = (over: Partial<PlayerEntity> = {}) =>
    ({
      id: 1,
      teamId: MY_TEAM,
      createdDay: TODAY - 21 * Y - 10,
      isGoalkeeper: false,
      currentSkills: skills,
      potentialSkills,
      coreSpecialty: null,
      coreSpecialtyTier: 'SILVER',
      ...over,
    }) as unknown as PlayerEntity;

  let seq = 0;
  const sale = (over: Partial<TransferMarketSaleEntity> = {}) =>
    ({
      id: `sale-${++seq}`,
      playerId: 100 + seq,
      playerName: `Sold ${seq}`,
      sellerTeamId: 's',
      sellerTeamName: 'Seller',
      buyerTeamId: 'b',
      buyerTeamName: 'Buyer',
      price: 1_000_000,
      season: 1,
      gameDay: TODAY - 2,
      ageDays: 21 * Y + 5,
      position: 'CM',
      positionGroup: 'OUT',
      potentialLevel: 13,
      coreSpecialty: null,
      coreSpecialtyTier: null,
      flags: 0,
      excluded: false,
      approximate: false,
      topSkills: ['passing', 'dribbling', 'composure', 'pace'],
      skills,
      passing: 11.5,
      dribbling: 10.4,
      composure: 10.2,
      pace: 9.1,
      ...over,
    }) as unknown as TransferMarketSaleEntity;

  let service: TransferCompareService;
  let auctionRepo: { findOne: jest.Mock; find: jest.Mock };
  let playerRepo: { findOneBy: jest.Mock };
  let teamRepo: { findOneBy: jest.Mock };
  let saleRepo: { find: jest.Mock };
  let store: Map<string, unknown>;
  let cache: { get: jest.Mock; set: jest.Mock };

  beforeEach(async () => {
    seq = 0;
    store = new Map();
    cache = {
      get: jest.fn(async (k: string) => store.get(k)),
      set: jest.fn(async (k: string, v: unknown) => {
        store.set(k, v);
      }),
    };
    auctionRepo = { findOne: jest.fn(), find: jest.fn(async () => []) };
    playerRepo = { findOneBy: jest.fn(async () => player()) };
    teamRepo = { findOneBy: jest.fn(async () => ({ id: MY_TEAM })) };
    saleRepo = {
      find: jest.fn(async () => [1, 2, 3, 4, 5, 6].map((i) => sale({ price: i * 100_000 }))),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransferCompareService,
        { provide: CACHE_MANAGER, useValue: cache },
        { provide: getRepositoryToken(AuctionEntity), useValue: auctionRepo },
        { provide: getRepositoryToken(PlayerEntity), useValue: playerRepo },
        { provide: getRepositoryToken(TeamEntity), useValue: teamRepo },
        { provide: getRepositoryToken(TransferMarketSaleEntity), useValue: saleRepo },
      ],
    }).compile();
    service = module.get(TransferCompareService);
  });

  describe('target resolution', () => {
    it('requires auctionId or playerId', async () => {
      await expect(service.compare(USER, {})).rejects.toBeInstanceOf(BadRequestException);
    });

    it('404s an auction that is not in flight', async () => {
      auctionRepo.findOne.mockResolvedValue(null);
      await expect(service.compare(USER, { auctionId: 'a1' })).rejects.toBeInstanceOf(
        NotFoundException,
      );
      const where = auctionRepo.findOne.mock.calls[0][0].where;
      expect(where.status._value).toEqual([AuctionStatus.ACTIVE, AuctionStatus.SETTLING]);
    });

    it("refuses another club's player that is not on the market", async () => {
      playerRepo.findOneBy.mockResolvedValue(player({ teamId: 'other-team' } as never));
      await expect(service.compare(USER, { playerId: 1 })).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(saleRepo.find).not.toHaveBeenCalled();
    });

    it('allows any viewer to compare an in-flight auction', async () => {
      auctionRepo.findOne.mockResolvedValue({ id: 'a1', player: player({ teamId: 'other' } as never) });
      const res = await service.compare(USER, { auctionId: 'a1' });
      expect(res.sales.length).toBeGreaterThan(0);
    });
  });

  describe('response', () => {
    it("never returns a sold player's skills (D5)", async () => {
      const res = await service.compare(USER, { playerId: 1 });
      const json = JSON.stringify(res.sales);
      for (const key of ['skills', 'passing', 'dribbling', 'composure', 'pace', 'topSkills']) {
        expect(json).not.toContain(`"${key}"`);
      }
      expect(res.sales[0]).toEqual(
        expect.objectContaining({ playerName: expect.any(String), seller: expect.any(Object) }),
      );
    });

    it('reports the searched window per top skill', async () => {
      const res = await service.compare(USER, { playerId: 1 });
      expect(res.target.topSkills[0]).toEqual({ key: 'passing', level: 11, range: [10, 12] });
      expect(res.target.ageGroup).toBe('developing');
    });

    it('drops seed rows in production only', async () => {
      saleRepo.find.mockResolvedValue(
        [1, 2, 3, 4, 5].map(() => sale({ flags: MARKET_SALE_FLAGS.SEED })),
      );
      const prev = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        expect((await service.compare(USER, { playerId: 1 })).sales).toHaveLength(0);
        store.clear();
        process.env.NODE_ENV = 'development';
        expect((await service.compare(USER, { playerId: 1 })).sales).toHaveLength(5);
      } finally {
        process.env.NODE_ENV = prev;
      }
    });
  });

  describe('cache', () => {
    it('serves the second identical request from cache', async () => {
      await service.compare(USER, { playerId: 1 });
      await service.compare('another-user', { playerId: 1 });
      expect(saleRepo.find).toHaveBeenCalledTimes(1);
      expect([...store.keys()].every((k) => k.startsWith('tc:v1:'))).toBe(true);
    });

    it('checks access before reading the cache', async () => {
      await service.compare(USER, { playerId: 1 });
      playerRepo.findOneBy.mockResolvedValue(player({ teamId: 'other-team' } as never));
      await expect(service.compare(USER, { playerId: 1 })).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('recomputes when the player changes (new signature)', async () => {
      await service.compare(USER, { playerId: 1 });
      playerRepo.findOneBy.mockResolvedValue(
        player({ currentSkills: { ...skills, technical: { ...skills.technical, passing: 12.2 } } } as never),
      );
      await service.compare(USER, { playerId: 1 });
      expect(saleRepo.find).toHaveBeenCalledTimes(2);
    });

    it('still answers when the cache is down', async () => {
      cache.get.mockRejectedValue(new Error('redis down'));
      cache.set.mockRejectedValue(new Error('redis down'));
      const res = await service.compare(USER, { playerId: 1 });
      expect(res.sales.length).toBeGreaterThan(0);
    });
  });

  describe('marketTags', () => {
    const auction = (price: number) => ({
      id: 'a1',
      currentPrice: price,
      player: player({ teamId: 'other' } as never),
    });

    it('tags against the live price but reuses cached stats', async () => {
      auctionRepo.find.mockResolvedValue([auction(50_000)]);
      expect((await service.marketTags())[0].tag).toBe('below');

      auctionRepo.find.mockResolvedValue([auction(5_000_000)]);
      expect((await service.marketTags())[0].tag).toBe('above');
      expect(saleRepo.find).toHaveBeenCalledTimes(1);
    });

    it('is unknown when there are too few comparable sales', async () => {
      saleRepo.find.mockResolvedValue([sale()]);
      auctionRepo.find.mockResolvedValue([auction(1_000_000)]);
      const [tag] = await service.marketTags();
      expect(tag.tag).toBe('unknown');
      expect(tag.median).toBeNull();
    });

    it('returns nothing without in-flight auctions and skips the sale query', async () => {
      expect(await service.marketTags()).toEqual([]);
      expect(saleRepo.find).not.toHaveBeenCalled();
    });
  });

  describe('marketIndex', () => {
    it('is cached per game day', async () => {
      saleRepo.find.mockResolvedValue([]);
      await service.marketIndex();
      await service.marketIndex();
      expect(saleRepo.find).toHaveBeenCalledTimes(1);
    });
  });
});

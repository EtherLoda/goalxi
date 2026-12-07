import {
  AuctionEntity,
  AuctionStatus,
  PlayerEntity,
  PlayerEventEntity,
  TeamEntity,
  TransferTransactionEntity,
} from '@goalxi/database';
import { LOGGER_SERVICE } from '@goalxi/logger';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource } from 'typeorm';
import { AuctionRedisRepository } from '../../redis/auction-redis.repository';
import { FinanceService } from '../finance/finance.service';
import { NotificationRedisService } from '../notification/notification-redis.service';
import { AuctionService } from './auction.service';

const mockTransferTxRepo = () => ({
  findOne: jest.fn(),
  find: jest.fn(),
  save: jest.fn(),
});

const mockQueue = () => ({
  add: jest.fn(),
});

const mockAuctionRedisRepo = () => ({
  getAuctionState: jest.fn(),
  initializeAuction: jest.fn(),
  placeBid: jest.fn(),
  addTeamBid: jest.fn(),
  getTeamBidAuctions: jest.fn(),
  cleanupAuction: jest.fn(),
  acquireSettlementLock: jest.fn(),
  releaseSettlementLock: jest.fn(),
});

describe('AuctionService', () => {
  let service: AuctionService;
  let auctionRepo: any;
  let playerRepo: any;
  let teamRepo: any;
  let historyRepo: any;
  let transferTxRepo: any;
  let financeService: any;
  let dataSource: any;
  let transferQueue: any;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuctionService,
        {
          provide: LOGGER_SERVICE,
          useValue: {
            log: jest.fn(),
            error: jest.fn(),
            warn: jest.fn(),
            debug: jest.fn(),
            info: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(AuctionEntity),
          useValue: {
            find: jest.fn(),
            findOne: jest.fn(),
            save: jest.fn(),
            update: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(PlayerEntity),
          useValue: {
            findOneBy: jest.fn(),
            findOne: jest.fn(),
            save: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(TeamEntity),
          useValue: {
            find: jest.fn(),
            findOneBy: jest.fn(),
            findOne: jest.fn(),
            save: jest.fn(),
            decrement: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(PlayerEventEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(TransferTransactionEntity),
          useFactory: mockTransferTxRepo,
        },
        {
          provide: FinanceService,
          useValue: {},
        },
        {
          provide: 'REDIS_AUCTION_CLIENT',
          useValue: {},
        },
        {
          provide: 'BullQueue_transfer-settlement',
          useFactory: mockQueue,
        },
        {
          provide: AuctionRedisRepository,
          useFactory: mockAuctionRedisRepo,
        },
        {
          provide: DataSource,
          useValue: {
            transaction: jest.fn(),
          },
        },
        {
          provide: NotificationRedisService,
          useValue: {
            createNotification: jest.fn(),
            publishGlobal: jest.fn(),
          },
        },
        {
          provide: ClsService,
          useValue: {
            get: jest.fn(),
            set: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<AuctionService>(AuctionService);
    auctionRepo = module.get(getRepositoryToken(AuctionEntity));
    playerRepo = module.get(getRepositoryToken(PlayerEntity));
    teamRepo = module.get(getRepositoryToken(TeamEntity));
    historyRepo = module.get(getRepositoryToken(PlayerEventEntity));
    transferTxRepo = module.get(getRepositoryToken(TransferTransactionEntity));
    financeService = module.get(FinanceService);
    dataSource = module.get(DataSource);
    transferQueue = module.get('BullQueue_transfer-settlement');
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAllInFlight', () => {
    it('should return in-flight auctions plus SOLD/EXPIRED within 3 minutes', async () => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
      try {
        const mockAuctions = [
          { id: 1, status: AuctionStatus.ACTIVE },
          { id: 2, status: AuctionStatus.SOLD },
        ];
        auctionRepo.find.mockResolvedValue(mockAuctions);

        const result = await service.findAllInFlight();

        expect(result).toEqual(mockAuctions);
        expect(auctionRepo.find).toHaveBeenCalledTimes(1);
        const call = auctionRepo.find.mock.calls[0][0];
        expect(call.relations).toEqual([
          'player',
          'team',
          'currentBidder',
          'winner',
        ]);
        expect(call.order).toEqual({ expiresAt: 'ASC' });
        expect(call.where).toHaveLength(4);
        expect(call.where[0]).toEqual({ status: AuctionStatus.ACTIVE });
        expect(call.where[1]).toEqual({ status: AuctionStatus.SETTLING });
        expect(call.where[2].status).toBe(AuctionStatus.SOLD);
        expect(call.where[2].updatedAt._type).toBe('moreThanOrEqual');
        expect(call.where[2].updatedAt._value).toEqual(
          new Date(1_700_000_000_000 - 3 * 60 * 1000),
        );
        expect(call.where[3].status).toBe(AuctionStatus.EXPIRED);
        expect(call.where[3].updatedAt._type).toBe('moreThanOrEqual');
        expect(call.where[3].updatedAt._value).toEqual(
          new Date(1_700_000_000_000 - 3 * 60 * 1000),
        );
      } finally {
        nowSpy.mockRestore();
      }
    });

    it('should preserve persisted bidHistory for recently SOLD auctions after Redis cleanup', async () => {
      const soldAuction: any = {
        id: 10,
        status: AuctionStatus.SOLD,
        bidHistory: [
          { teamId: 7, amount: 500000, timestamp: '2026-12-07T12:00:00.000Z' },
        ],
      };
      auctionRepo.find.mockResolvedValue([soldAuction]);
      teamRepo.find.mockResolvedValue([{ id: 7, name: 'Winner FC' }]);

      const result = await service.findAllInFlight();

      expect(result[0].bidHistory).toEqual([
        {
          teamId: 7,
          amount: 500000,
          timestamp: '2026-12-07T12:00:00.000Z',
          teamName: 'Winner FC',
        },
      ]);
    });
  });

  describe('placeBid on ended auctions', () => {
    it.each([AuctionStatus.SOLD, AuctionStatus.EXPIRED])(
      'should reject bidding on a %s auction',
      async (endedStatus) => {
        const qb = {
          where: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue({
            id: 42,
            teamId: 2,
            status: endedStatus,
            expiresAt: new Date(Date.now() + 60_000),
          }),
        };
        const mockManager = {
          getRepository: jest.fn((entity) => {
            if (entity === TeamEntity) {
              return {
                findOne: jest.fn().mockResolvedValue({ id: 1, userId: 'u1' }),
              };
            }
            return {};
          }),
          createQueryBuilder: jest.fn().mockReturnValue(qb),
        };
        dataSource.transaction.mockImplementation((cb: any) => cb(mockManager));

        await expect(
          service.placeBid('u1' as any, 42, { amount: 200000 }),
        ).rejects.toThrow(new BadRequestException('Auction is not active'));
      },
    );
  });

  describe('createAuction', () => {
    it('should create an auction successfully', async () => {
      const userId = 'user-1' as any;
      const dto = {
        playerId: 1,
        startPrice: 10000,
        buyoutPrice: 50000,
        durationHours: 24,
      };

      const mockTeam = { id: 1, userId };
      const mockPlayer = { id: 1, teamId: 1 };
      const mockAuction = { id: 1, ...dto };

      teamRepo.findOneBy.mockResolvedValue(mockTeam);
      playerRepo.findOneBy.mockResolvedValue(mockPlayer);
      auctionRepo.findOne.mockResolvedValue(null);
      auctionRepo.save.mockResolvedValue(mockAuction);

      const result = await service.createAuction(userId, dto);

      expect(result).toEqual(mockAuction);
      expect(auctionRepo.save).toHaveBeenCalled();
    });

    it('should default listing duration to 48 hours when durationHours is omitted', async () => {
      const userId = 'user-1' as any;
      const dto = {
        playerId: 1,
        startPrice: 10000,
        buyoutPrice: 50000,
      };
      const fixedNow = new Date('2026-12-07T12:00:00.000Z');
      jest.useFakeTimers().setSystemTime(fixedNow);

      try {
        teamRepo.findOneBy.mockResolvedValue({ id: 1, userId });
        playerRepo.findOneBy.mockResolvedValue({ id: 1, teamId: 1 });
        auctionRepo.findOne.mockResolvedValue(null);
        auctionRepo.save.mockImplementation(async (a: any) => ({ ...a, id: 99 }));

        const result = await service.createAuction(userId, dto);

        const expectedEndsAt = new Date(
          fixedNow.getTime() + 48 * 60 * 60 * 1000,
        );
        expect(result.expiresAt).toEqual(expectedEndsAt);
      } finally {
        jest.useRealTimers();
      }
    });

    it('should throw error if user has no team', async () => {
      const userId = 'user-1' as any;
      const dto = {
        playerId: 1,
        startPrice: 10000,
        buyoutPrice: 50000,
        durationHours: 24,
      };

      teamRepo.findOneBy.mockResolvedValue(null);

      await expect(service.createAuction(userId, dto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw error if player not found', async () => {
      const userId = 'user-1' as any;
      const dto = {
        playerId: 1,
        startPrice: 10000,
        buyoutPrice: 50000,
        durationHours: 24,
      };

      const mockTeam = { id: 1, userId };
      teamRepo.findOneBy.mockResolvedValue(mockTeam);
      playerRepo.findOneBy.mockResolvedValue(null);

      await expect(service.createAuction(userId, dto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw error if user does not own player', async () => {
      const userId = 'user-1' as any;
      const dto = {
        playerId: 1,
        startPrice: 10000,
        buyoutPrice: 50000,
        durationHours: 24,
      };

      const mockTeam = { id: 1, userId };
      const mockPlayer = { id: 1, teamId: 2 };

      teamRepo.findOneBy.mockResolvedValue(mockTeam);
      playerRepo.findOneBy.mockResolvedValue(mockPlayer);

      await expect(service.createAuction(userId, dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw error if player already in auction', async () => {
      const userId = 'user-1' as any;
      const dto = {
        playerId: 1,
        startPrice: 10000,
        buyoutPrice: 50000,
        durationHours: 24,
      };

      const mockTeam = { id: 1, userId };
      const mockPlayer = { id: 1, teamId: 1 };
      const existingAuction = { id: 1, status: AuctionStatus.ACTIVE };

      teamRepo.findOneBy.mockResolvedValue(mockTeam);
      playerRepo.findOneBy.mockResolvedValue(mockPlayer);
      auctionRepo.findOne.mockResolvedValue(existingAuction);

      await expect(service.createAuction(userId, dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw error if buyout price <= start price', async () => {
      const userId = 'user-1' as any;
      const dto = {
        playerId: 1,
        startPrice: 50000,
        buyoutPrice: 40000,
        durationHours: 24,
      };

      const mockTeam = { id: 1, userId };
      const mockPlayer = { id: 1, teamId: 1 };

      teamRepo.findOneBy.mockResolvedValue(mockTeam);
      playerRepo.findOneBy.mockResolvedValue(mockPlayer);
      auctionRepo.findOne.mockResolvedValue(null);

      await expect(service.createAuction(userId, dto)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('onModuleInit (recovery)', () => {
    // [Security hardening] `onModuleInit` runs in Nest's startup
    // pipeline — a thrown error would refuse to bring the API up.
    // The recovery calls are best-effort: the next cron tick or the
    // next bid on an affected row will pick up the slack.
    it('should not throw when recoverStuckSettlingAuctions fails', async () => {
      // Force the SETTLING scan to throw (e.g. Redis/Db blip).
      // `extendExpiredAuctions` should still run.
      auctionRepo.find
        .mockRejectedValueOnce(new Error('redis is down'))
        .mockResolvedValueOnce([]);

      await expect(service.onModuleInit()).resolves.not.toThrow();
      // extendExpiredAuctions is gated on the second find() — if
      // it ran, we should have made it past the failed first one.
      expect(auctionRepo.find).toHaveBeenCalledTimes(2);
    });

    it('should not throw when extendExpiredAuctions fails', async () => {
      // Recovery succeeds (empty SETTLING list), extension throws.
      auctionRepo.find
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(new Error('redis is down'));

      await expect(service.onModuleInit()).resolves.not.toThrow();
      expect(auctionRepo.find).toHaveBeenCalledTimes(2);
    });

    it('should run both recovery steps when the world is healthy', async () => {
      auctionRepo.find.mockResolvedValue([]);

      await expect(service.onModuleInit()).resolves.not.toThrow();
      // First call: SETTLING scan (recoverStuckSettlingAuctions)
      // Second call: expired auctions scan (extendExpiredAuctions)
      expect(auctionRepo.find).toHaveBeenCalledTimes(2);
    });
  });
});

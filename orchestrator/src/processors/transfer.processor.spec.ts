import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Job } from 'bullmq';
import { TransferProcessor } from './transfer.processor';
import { LOGGER_SERVICE_PROVIDER, mockLogger } from '../test-utils/test-logger';
import { NotificationService } from '../notification/notification.service';
import {
  AuctionEntity,
  AuctionStatus,
  PlayerEntity,
  PlayerEventEntity,
  PlayerTransactionEntity,
  TeamEntity,
  FinanceEntity,
  TransactionEntity,
  TransferTransactionEntity,
  TransferMarketSaleEntity,
  TransferTransactionStatus,
} from '@goalxi/database';

/**
 * `TransferProcessor` is the worker that moves money and players between
 * clubs. It had **zero** tests.
 *
 * That matters more than the usual "untested file" complaint: every
 * branch here either moves a balance or is a concurrency guard whose
 * failure mode is silent and permanent. The hazards pinned:
 *
 *   - the claim CAS. Two workers racing one row must produce exactly one
 *     settlement; a regression double-pays a club.
 *   - the FAILED-path CAS. A naive `update(id, { FAILED })` would
 *     overwrite a sibling worker's `COMPLETED`, after which the recovery
 *     cron CANCELS an auction that is already SOLD.
 *   - the balance check. It must read under a write lock and must
 *     account for `lockedCash` — a club with £2m committed to active
 *     bids does not have £2m to spend.
 *   - post-commit notifications. They must never roll back a transfer
 *     that has already settled.
 *
 * DI note: only `transferTxRepo` and `notificationService` are read off
 * `this`. The other seven injected repositories are dead constructor
 * parameters and are stubbed with `{}`; the settlement path goes through
 * `manager.getRepository(...)`.
 */
describe('TransferProcessor', () => {
  const TX_ID = '1';
  const AUCTION_ID = 10;
  const BUYER = 1;
  const SELLER = 2;
  const PLAYER_ID = 42;
  const FEE = 1_000_000;

  let processor: TransferProcessor;

  let transferTxRepo: { findOne: jest.Mock; update: jest.Mock };
  let notificationService: { create: jest.Mock };
  let dataSource: { transaction: jest.Mock };

  let repos: Record<string, any>;
  let managerCreate: jest.Mock;
  let managerSave: jest.Mock;
  let priorTrades: Array<{ sellerTeamId: number; buyerTeamId: number; gameDay: number }>;
  let financeQuery: { where: jest.Mock; setLock: jest.Mock; getOne: jest.Mock };
  let rows: Record<string, any>;
  let txCalls: number;
  /** When set, the settlement transaction (call 1) throws. */
  let settlementError: Error | null;

  const finance = (teamId: number, balance: number) => ({
    id: teamId * 100,
    teamId,
    balance,
  });

  const job = (over: Record<string, unknown> = {}) =>
    ({
      data: {
        type: 'AUCTION_COMPLETE',
        transactionId: TX_ID,
        auctionId: AUCTION_ID,
        playerId: PLAYER_ID,
        buyerTeamId: BUYER,
        sellerTeamId: SELLER,
        amount: FEE,
        season: 1,
        traceId: 'trace-1',
        ...over,
      },
    }) as unknown as Job<any>;

  /** The single `update` call whose patch sets `status`. */
  const updateSetting = (status: string) =>
    transferTxRepo.update.mock.calls.find((c) => c[1]?.status === status);

  /** Rows written through `manager.create(Entity, row)`. */
  const createdWith = (entityName: string) =>
    managerCreate.mock.calls
      .filter((c) => c[0]?.name === entityName)
      .map((c) => c[1]);

  const resetRows = () => {
    rows = {
      buyerTeam: { id: BUYER, userId: 'buyer-user', lockedCash: 0 },
      sellerTeam: { id: SELLER, userId: 'seller-user' },
      'team:1': { id: BUYER, name: 'Buyer FC', userId: 'buyer-user', lockedCash: 0 },
      'team:2': { id: SELLER, name: 'Seller FC', userId: 'seller-user' },
      'finance:1': finance(BUYER, 5_000_000),
      'finance:2': finance(SELLER, 1_000_000),
      player: {
        id: PLAYER_ID,
        name: 'Test Player',
        teamId: SELLER,
        onTransfer: true,
        createdDay: 0,
        isGoalkeeper: false,
        position: 'CM',
        currentSkills: {
          physical: { pace: 10, strength: 10 },
          technical: { finishing: 10, passing: 12, dribbling: 11, defending: 8 },
          mental: { positioning: 9, composure: 9 },
          setPieces: { freeKicks: 5, penalties: 5 },
        },
        potentialSkills: {
          physical: { pace: 14, strength: 12 },
          technical: { finishing: 12, passing: 15, dribbling: 14, defending: 10 },
          mental: { positioning: 12, composure: 12 },
          setPieces: { freeKicks: 8, penalties: 8 },
        },
      },
      auction: {
        id: AUCTION_ID,
        bidLockAmount: FEE,
        currentBidderId: BUYER,
        startPrice: 500_000,
        bidHistory: [
          { teamId: BUYER, amount: 600_000, timestamp: 't1' },
          { teamId: 99, amount: 800_000, timestamp: 't2' },
          { teamId: BUYER, amount: FEE, timestamp: 't3' },
        ],
      },
    };
  };

  /** Fake `transfer_transaction` row, so the CAS criteria are load-bearing. */
  let txRow: Record<string, any>;

  /**
   * Minimal stand-in for TypeORM's conditional `update(criteria, patch)`.
   *
   * The whole point of the processor's concurrency handling is the
   * `where` clause — `status: In([PENDING, PROCESSING])` is what stops a
   * losing worker from stamping FAILED over a sibling's COMPLETED. A mock
   * that just returns a fixed `affected` cannot see that clause at all,
   * and deleting it would leave every test green. So this evaluates the
   * criteria against a fake row instead.
   *
   * `FindOperator._value` is TypeORM-internal, but it is the only way to
   * read back an `In([...])` operand without a real DataSource.
   */
  const casUpdate = jest.fn();

  /** Body of {@link casUpdate}; reinstalled on every `beforeEach`. */
  const applyCas = async (criteria: any, patch: any) => {
    if (!txRow) return { affected: 0 }; // row vanished
    const wanted = criteria?.status;
    const allowed = !wanted
      ? null // unconditional
      : Array.isArray(wanted)
        ? wanted
        : Array.isArray(wanted?._value)
          ? wanted._value
          : [wanted];

    if (allowed && !allowed.includes(txRow.status)) {
      return { affected: 0 };
    }
    Object.assign(txRow, patch);
    return { affected: 1 };
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    // `clearAllMocks` drops recorded calls but NOT implementations, so a
    // test that swaps this out would otherwise leak into the next one.
    casUpdate.mockImplementation(applyCas);
    mockLogger.child.mockReturnValue(mockLogger);
    resetRows();
    priorTrades = [];

    repos = {
      AuctionEntity: {
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        findOne: jest.fn(async () => rows.auction),
      },
      PlayerEntity: {
        findOne: jest.fn(async () => rows.player),
        save: jest.fn(async (r: any) => r),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        // Senior squad-size gate for incoming transfers.
        count: jest.fn(async () => 0),
      },
      TeamEntity: {
        findOne: jest.fn(async ({ where }: any) => rows[`team:${where.id}`]),
        decrement: jest.fn().mockResolvedValue({ affected: 1 }),
      },
      FinanceEntity: { save: jest.fn(async (r: any) => r) },
      TransactionEntity: { save: jest.fn(async (r: any) => r) },
      PlayerEventEntity: { save: jest.fn(async (r: any) => r) },
      PlayerTransactionEntity: { save: jest.fn(async (r: any) => r) },
      // Reciprocal-trade lookup before the market snapshot (§5.1).
      TransferMarketSaleEntity: {
        createQueryBuilder: jest.fn(() => {
          const qb: any = {
            select: jest.fn(() => qb),
            where: jest.fn(() => qb),
            andWhere: jest.fn(() => qb),
            getMany: jest.fn(async () => priorTrades),
          };
          return qb;
        }),
      },
      // `scheduleSeasonWeek` asks the fixture list which week we are in;
      // without this entry `manager.getRepository(MatchEntity)` is
      // undefined and the settlement throws before writing a ledger row.
      MatchEntity: {
        findOne: jest.fn(async () => ({ season: 1, week: 4 })),
      },
    };

    // Finance rows are reached via a query builder — that is where the
    // pessimistic lock is taken — so route by the bound `:teamId`.
    let boundTeamId = '';
    financeQuery = {
      where: jest.fn((_w: string, params: any) => {
        boundTeamId = String(params?.teamId ?? '');
        return financeQuery;
      }),
      setLock: jest.fn(() => financeQuery),
      getOne: jest.fn(async () => rows[`finance:${boundTeamId}`]),
    };

    managerCreate = jest.fn((_e: any, row: any) => row);
    managerSave = jest.fn(async (r: any) => r);
    const manager = {
      getRepository: jest.fn((entity: any) => repos[entity?.name]),
      createQueryBuilder: jest.fn(() => financeQuery),
      create: managerCreate,
      save: managerSave,
    };

    txCalls = 0;
    settlementError = null;
    dataSource = {
      transaction: jest.fn(async (cb: any) => {
        txCalls++;
        // Mirrors TypeORM: a throwing callback rolls back and rethrows.
        // Only the settlement (call 1) can fail; the cleanup (call 2)
        // must still run.
        if (txCalls === 1 && settlementError) throw settlementError;
        return cb(manager);
      }),
    };

    transferTxRepo = {
      findOne: jest.fn(async () => txRow),
      update: casUpdate,
    };

    // Default: an unclaimed PENDING row, which is claimable.
    txRow = {
      id: TX_ID,
      status: TransferTransactionStatus.PENDING,
      claimedAt: null,
      failureReason: null,
    };

    notificationService = { create: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LOGGER_SERVICE_PROVIDER,
        TransferProcessor,
        { provide: DataSource, useValue: dataSource },
        { provide: NotificationService, useValue: notificationService },
        {
          provide: getRepositoryToken(TransferTransactionEntity),
          useValue: transferTxRepo,
        },
        // Dead constructor params — stubbed so Nest can resolve them.
        { provide: getRepositoryToken(AuctionEntity), useValue: {} },
        { provide: getRepositoryToken(PlayerEntity), useValue: {} },
        { provide: getRepositoryToken(TeamEntity), useValue: {} },
        { provide: getRepositoryToken(PlayerEventEntity), useValue: {} },
        { provide: getRepositoryToken(PlayerTransactionEntity), useValue: {} },
        { provide: getRepositoryToken(FinanceEntity), useValue: {} },
        { provide: getRepositoryToken(TransactionEntity), useValue: {} },
      ],
    }).compile();

    processor = module.get<TransferProcessor>(TransferProcessor);
  });

  describe('claim / idempotency', () => {
    it('throws when the transaction row does not exist', async () => {
      txRow = null as any;
      await expect(processor.process(job())).rejects.toThrow(/not found/);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('skips a COMPLETED transaction without touching any row', async () => {
      txRow = { id: TX_ID, status: TransferTransactionStatus.COMPLETED };

      await processor.process(job());

      // A duplicate BullMQ delivery must be a complete no-op.
      expect(casUpdate).not.toHaveBeenCalled();
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('refuses to take over a FAILED transaction', async () => {
      txRow = {
        id: TX_ID,
        status: TransferTransactionStatus.FAILED,
        failureReason: 'insufficient balance',
      };

      await expect(processor.process(job())).rejects.toThrow(
        /previously failed: insufficient balance/,
      );
      // Re-running cannot fix a terminal row, and must not start a
      // cleanup transaction for one.
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('refuses when a fresh PROCESSING claim belongs to another worker', async () => {
      txRow = {
        id: TX_ID,
        status: TransferTransactionStatus.PROCESSING,
        claimedAt: new Date(),
      };

      await expect(processor.process(job())).rejects.toThrow(
        /already being processed/,
      );
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('takes over a stale PROCESSING claim (crashed-worker escape hatch)', async () => {
      txRow = {
        id: TX_ID,
        status: TransferTransactionStatus.PROCESSING,
        claimedAt: new Date(Date.now() - 11 * 60 * 1000),
      };

      await processor.process(job());

      expect(updateSetting(TransferTransactionStatus.PROCESSING)).toBeTruthy();
      expect(updateSetting(TransferTransactionStatus.COMPLETED)).toBeTruthy();
    });

    it('aborts settlement when the claim CAS affects no rows', async () => {
      // Both racers see "claimable"; only one UPDATE lands.
      casUpdate.mockResolvedValue({ affected: 0 });

      await expect(processor.process(job())).rejects.toThrow(/CAS race/);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('balance safety', () => {
    it('throws when the buyer team is missing', async () => {
      rows['team:1'] = null;
      await expect(processor.process(job())).rejects.toThrow(/Buyer team/);
    });

    it('throws when the buyer has no finance row', async () => {
      rows['finance:1'] = null;
      await expect(processor.process(job())).rejects.toThrow(
        /Buyer finance record not found/,
      );
    });

    it('throws when the seller has no finance row', async () => {
      rows['finance:2'] = null;
      await expect(processor.process(job())).rejects.toThrow(
        /Seller finance record not found/,
      );
    });

    it('rejects a buyer whose balance is short', async () => {
      rows['finance:1'] = finance(BUYER, FEE - 1);
      await expect(processor.process(job())).rejects.toThrow(
        /insufficient balance/,
      );
    });

    it('subtracts lockedCash before deciding affordability', async () => {
      // £2m on hand but £2m committed to active bids, so a £1m fee is
      // not affordable. This is what stops a club over-committing across
      // concurrent auctions.
      rows['team:1'] = {
        id: BUYER,
        userId: 'buyer-user',
        lockedCash: 2_000_000,
      };
      rows['finance:1'] = finance(BUYER, 2_000_000);

      await expect(processor.process(job())).rejects.toThrow(
        /insufficient balance/,
      );
    });

    it('reads the balance under a pessimistic write lock', async () => {
      await processor.process(job());

      // Without the lock, two concurrent settlements read the same
      // balance and one increment is silently lost.
      expect(financeQuery.setLock).toHaveBeenCalledWith('pessimistic_write');
    });
  });

  describe('settlement', () => {
    it('debits the buyer by `amount` and credits the seller minus the 3% floor agent commission when tenure is full/unknown', async () => {
      await processor.process(job());

      const expectedAgentFee = Math.round(FEE * 0.03);
      expect(rows['finance:1'].balance).toBe(5_000_000 - FEE);
      expect(rows['finance:2'].balance).toBe(
        1_000_000 + FEE - expectedAgentFee,
      );
    });

    it('records buyer debit, seller credit, and seller agent commission (macro money sink)', async () => {
      await processor.process(job());

      const expectedAgentFee = Math.round(FEE * 0.03);
      const ledger = createdWith('TransactionEntity');
      const amounts = ledger.map((r: any) => r.amount);
      expect(amounts).toEqual([-FEE, FEE, -expectedAgentFee]);
      // Money sink: total money across all clubs shrinks by the agent commission.
      expect(amounts.reduce((a: number, b: number) => a + b, 0)).toBe(
        -expectedAgentFee,
      );
      expect(ledger[0].type).not.toBe(ledger[1].type);
      // All rows carry the fixture-derived week.
      expect(ledger.map((r: any) => r.week)).toEqual([4, 4, 4]);
      expect(ledger[2].description).toMatch(/Transfer agent commission/);
    });

    it('applies the single tenure formula: 12% on day-0 flip, ~6.86% at 132 days, fixed 3% at >= 231 days', async () => {
      const { currentGameDay } = jest.requireActual('@goalxi/database');
      const today = currentGameDay();

      // Case 1: Day-0 flip (12%)
      rows.player.joinedTeamDay = today;
      await processor.process(job());
      expect(rows['finance:2'].balance).toBe(
        1_000_000 + FEE - 120_000,
      );
      // Buyer starts fresh tenure on the sale day and previousClubId records seller.
      expect(rows.player.joinedTeamDay).toBe(today);
      expect(rows.player.previousClubId).toBe(SELLER);
      expect(rows.player.previousClubDays).toBe(0);

      // Case 2: 132 days held -> 0.03 + 0.09 * (1 - 132/231) = 6.8571% -> 68,571
      resetRows();
      txRow = {
        id: TX_ID,
        status: TransferTransactionStatus.PENDING,
        claimedAt: null,
        failureReason: null,
      };
      rows.player.joinedTeamDay = today - 132;
      await processor.process(job());
      expect(rows['finance:2'].balance).toBe(
        1_000_000 + FEE - 68_571,
      );
      expect(rows.player.previousClubId).toBe(SELLER);
      expect(rows.player.previousClubDays).toBe(132);

      // Case 3: 300 days held (> 3 seasons = 231 days) -> fixed 3% -> 30,000
      resetRows();
      txRow = {
        id: TX_ID,
        status: TransferTransactionStatus.PENDING,
        claimedAt: null,
        failureReason: null,
      };
      rows.player.joinedTeamDay = today - 300;
      await processor.process(job());
      expect(rows['finance:2'].balance).toBe(
        1_000_000 + FEE - 30_000,
      );
    });

    it('charges fixed 3% for mother-club players even on day 0 and preserves motherClubId after sale', async () => {
      const { currentGameDay } = jest.requireActual('@goalxi/database');
      const today = currentGameDay();
      rows.player.joinedTeamDay = today; // Day 0
      rows.player.motherClubId = SELLER;

      await processor.process(job());

      // Mother club overrides day-0 12% rate down to fixed 3%.
      expect(rows['finance:2'].balance).toBe(
        1_000_000 + FEE - 30_000,
      );
      const ledger = createdWith('TransactionEntity');
      expect(ledger[2].description).toMatch(/mother club/);
      // `motherClubId` is immutable: stays SELLER even after moving to BUYER.
      expect(rows.player.teamId).toBe(BUYER);
      expect(rows.player.motherClubId).toBe(SELLER);
      expect(rows.player.previousClubId).toBe(SELLER);
    });

    it('removes the -10% mother-club wage discount when sold out of mother club and leaves non-mother-club transfers unchanged', async () => {
      const skills = {
        physical: { pace: 11, strength: 9 },
        technical: { passing: 7, defending: 10, dribbling: 4, finishing: 6 },
        mental: { composure: 8, positioning: 12 },
        setPieces: { freeKicks: 6, penalties: 4 },
      };

      // Case 1: leaving mother club -> wage recalculated to standard (12,500)
      rows.player.motherClubId = SELLER;
      rows.player.currentSkills = skills;
      rows.player.isGoalkeeper = false;
      rows.player.currentWage = 11200;
      await processor.process(job());
      expect(rows.player.currentWage).toBe(12500);

      // Case 2: returning to mother club -> wage recalculated with -10% (11,200)
      resetRows();
      txRow = {
        id: TX_ID,
        status: TransferTransactionStatus.PENDING,
        claimedAt: null,
        failureReason: null,
      };
      rows.player.motherClubId = BUYER;
      rows.player.currentSkills = skills;
      rows.player.isGoalkeeper = false;
      rows.player.currentWage = 12500;
      await processor.process(job());
      expect(rows.player.currentWage).toBe(11200);

      // Case 3: transferring between two non-mother clubs -> wage untouched
      resetRows();
      txRow = {
        id: TX_ID,
        status: TransferTransactionStatus.PENDING,
        claimedAt: null,
        failureReason: null,
      };
      rows.player.motherClubId = 999;
      rows.player.currentSkills = skills;
      rows.player.isGoalkeeper = false;
      rows.player.currentWage = 9800;
      await processor.process(job());
      expect(rows.player.currentWage).toBe(9800);
    });

    it('pays mother club (2%) and previous club (tiered 0-3%) solidarity separately and notifies both', async () => {
      const { currentGameDay } = jest.requireActual('@goalxi/database');
      const today = currentGameDay();
      const MOTHER_CLUB = 3;
      const PREV_CLUB = 4;
      rows[`finance:${MOTHER_CLUB}`] = finance(MOTHER_CLUB, 200_000);
      rows[`finance:${PREV_CLUB}`] = finance(PREV_CLUB, 300_000);
      rows[`team:${MOTHER_CLUB}`] = { id: MOTHER_CLUB, userId: 'user-mother', name: 'Mother FC' };
      rows[`team:${PREV_CLUB}`] = { id: PREV_CLUB, userId: 'user-prev', name: 'Prev FC' };
      rows.player.joinedTeamDay = today - 77; // 1 season -> 9% agent fee
      rows.player.motherClubId = MOTHER_CLUB;
      rows.player.previousClubId = PREV_CLUB;
      rows.player.previousClubDays = 100; // 1..2 seasons -> 2%

      await processor.process(job());

      const expectedAgentFee = Math.round(FEE * 0.09);
      const expectedMotherCut = Math.round(FEE * 0.02);
      const expectedPrevCut = Math.round(FEE * 0.02);
      expect(rows['finance:1'].balance).toBe(5_000_000 - FEE);
      expect(rows[`finance:${MOTHER_CLUB}`].balance).toBe(200_000 + expectedMotherCut);
      expect(rows[`finance:${PREV_CLUB}`].balance).toBe(300_000 + expectedPrevCut);
      expect(rows['finance:2'].balance).toBe(
        1_000_000 + FEE - expectedAgentFee - expectedMotherCut - expectedPrevCut,
      );
      expect(notificationService.create).toHaveBeenCalledWith(
        'user-mother',
        'TRANSFER_SOLIDARITY_RECEIVED',
        'notification.transferSolidarityMother',
        expect.objectContaining({ amount: expectedMotherCut, rate: 2, transferPrice: FEE }),
      );
      expect(notificationService.create).toHaveBeenCalledWith(
        'user-prev',
        'TRANSFER_SOLIDARITY_RECEIVED',
        'notification.transferSolidarityPrevious',
        expect.objectContaining({ amount: expectedPrevCut, rate: 2, transferPrice: FEE }),
      );
    });

    it('stacks mother club and previous club shares into one payout (up to 5%) and supports buyer buyback', async () => {
      const { currentGameDay } = jest.requireActual('@goalxi/database');
      const today = currentGameDay();
      // Buyer (team 1) is both mother club and immediate previous club (held 200d -> 3% + 2% = 5%).
      rows.player.joinedTeamDay = today - 231; // 3 seasons -> 3% agent fee
      rows.player.motherClubId = BUYER;
      rows.player.previousClubId = BUYER;
      rows.player.previousClubDays = 200;

      await processor.process(job());

      const expectedAgentFee = Math.round(FEE * 0.03);
      const expectedSolidarity = Math.round(FEE * 0.05);
      // Buyer pays FEE and receives back 5% solidarity cleanly on the same finance row.
      expect(rows['finance:1'].balance).toBe(5_000_000 - FEE + expectedSolidarity);
      expect(rows['finance:2'].balance).toBe(
        1_000_000 + FEE - expectedAgentFee - expectedSolidarity,
      );
      expect(notificationService.create).toHaveBeenCalledWith(
        'buyer-user',
        'TRANSFER_SOLIDARITY_RECEIVED',
        'notification.transferSolidarityBoth',
        expect.objectContaining({ amount: expectedSolidarity, rate: 5 }),
      );
    });

    it('moves the player to the buyer and clears onTransfer', async () => {
      await processor.process(job());

      expect(repos.PlayerEntity.save).toHaveBeenCalled();
      expect(rows.player.teamId).toBe(BUYER);
      expect(rows.player.onTransfer).toBe(false);
    });

    it('marks the auction SOLD with the buyer as winner', async () => {
      await processor.process(job());

      const sold = repos.AuctionEntity.update.mock.calls.find(
        (c: any[]) => c[1]?.status === AuctionStatus.SOLD,
      );
      expect(sold).toBeTruthy();
      expect(sold![1]).toEqual(expect.objectContaining({ winnerId: BUYER }));
    });

    it('leaves auction.endsAt alone (single-purpose column)', async () => {
      await processor.process(job());

      const sold = repos.AuctionEntity.update.mock.calls.find(
        (c: any[]) => c[1]?.status === AuctionStatus.SOLD,
      );
      // It used to be stamped by both the buyout handler and here, giving
      // one nullable column two different meanings.
      expect(sold![1].endsAt).toBeUndefined();
    });

    it('stamps the transaction COMPLETED with a settledAt', async () => {
      await processor.process(job());

      const done = updateSetting(TransferTransactionStatus.COMPLETED);
      expect(done).toBeTruthy();
      expect(done![1].settledAt).toBeInstanceOf(Date);
    });

    it('writes a TRANSFER player event carrying the full deal', async () => {
      await processor.process(job());

      expect(createdWith('PlayerEventEntity')).toEqual([
        expect.objectContaining({
          playerId: PLAYER_ID,
          details: expect.objectContaining({
            fromTeamId: SELLER,
            toTeamId: BUYER,
            price: FEE,
            auctionId: AUCTION_ID,
          }),
        }),
      ]);
    });

    it('writes a player transaction row linking both clubs', async () => {
      await processor.process(job());

      expect(createdWith('PlayerTransactionEntity')).toEqual([
        expect.objectContaining({
          playerId: PLAYER_ID,
          fromTeamId: SELLER,
          toTeamId: BUYER,
          price: FEE,
          pwi: expect.any(Number),
          ageDays: expect.any(Number),
        }),
      ]);
    });

    it("releases the buyer's lockedCash on AUCTION_COMPLETE", async () => {
      await processor.process(job());

      // Regression guard: the old comparison was inverted, so the
      // winner's lockedCash was never released and their availableFunds
      // drifted lower every season.
      expect(repos.TeamEntity.decrement).toHaveBeenCalledWith(
        { id: BUYER },
        'lockedCash',
        FEE,
      );
    });
  });

  describe('failure path', () => {
    beforeEach(() => {
      settlementError = new Error('settlement exploded');
    });

    it('stamps FAILED with the reason and rethrows', async () => {
      await expect(processor.process(job())).rejects.toThrow(
        'settlement exploded',
      );

      const failed = updateSetting(TransferTransactionStatus.FAILED);
      expect(failed).toBeTruthy();
      expect(failed![1].failureReason).toBe('settlement exploded');
    });

    it('cancels the auction and un-freezes the player in one cleanup tx', async () => {
      await expect(processor.process(job())).rejects.toThrow();

      // Settlement (rolled back) + cleanup = two transactions.
      expect(dataSource.transaction).toHaveBeenCalledTimes(2);

      const cancelled = repos.AuctionEntity.update.mock.calls.find(
        (c: any[]) => c[1]?.status === AuctionStatus.CANCELLED,
      );
      expect(cancelled).toBeTruthy();
      expect(repos.PlayerEntity.update).toHaveBeenCalledWith(PLAYER_ID, {
        onTransfer: false,
      });
    });

    it("releases the buyer's locked cash during cleanup", async () => {
      await expect(processor.process(job())).rejects.toThrow();

      expect(repos.TeamEntity.decrement).toHaveBeenCalledWith(
        { id: BUYER },
        'lockedCash',
        FEE,
      );
    });

    it('skips the cleanup when the FAILED CAS affects no rows', async () => {
      // A sibling worker settled the row (COMPLETED) while ours was
      // failing. The FAILED CAS filters on
      // `status IN (PENDING, PROCESSING)`, so it must affect 0 rows and
      // the cleanup must be skipped — otherwise we CANCEL an auction
      // that is already SOLD. This is the regression the CAS exists for.
      dataSource.transaction.mockImplementation(async () => {
        txRow = { ...txRow, status: TransferTransactionStatus.COMPLETED };
        throw new Error('settlement exploded');
      });

      await expect(processor.process(job())).rejects.toThrow(
        'settlement exploded',
      );

      expect(txRow.status).toBe(TransferTransactionStatus.COMPLETED);
      // No second transaction, so no CANCELLED write.
      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      const cancelled = repos.AuctionEntity.update.mock.calls.find(
        (c: any[]) => c[1]?.status === AuctionStatus.CANCELLED,
      );
      expect(cancelled).toBeUndefined();
    });
  });

  describe('notifications', () => {
    it('notifies both clubs after the transaction commits', async () => {
      await processor.process(job());

      expect(notificationService.create).toHaveBeenCalledTimes(2);
      expect(notificationService.create).toHaveBeenCalledWith(
        'buyer-user',
        expect.any(String),
        expect.any(String),
        expect.objectContaining({ amount: FEE }),
      );
      expect(notificationService.create).toHaveBeenCalledWith(
        'seller-user',
        expect.any(String),
        expect.any(String),
        expect.objectContaining({ amount: FEE }),
      );
    });

    it('does not roll back a settled transfer when a notification fails', async () => {
      notificationService.create.mockRejectedValue(new Error('redis down'));

      // Resolves, not rejects: the money already moved.
      await expect(processor.process(job())).resolves.toBeUndefined();
      expect(rows['finance:1'].balance).toBe(5_000_000 - FEE);
    });
  });
  describe('transfer-compare snapshot', () => {
    const savedSales = () =>
      managerSave.mock.calls
        .map((c) => c[0])
        .filter((r) => r instanceof TransferMarketSaleEntity);

    it('writes one market sale for a completed auction', async () => {
      await processor.process(job());
      const sales = savedSales();
      expect(sales).toHaveLength(1);
      expect(sales[0]).toMatchObject({
        transferTransactionId: TX_ID,
        auctionId: AUCTION_ID,
        playerId: PLAYER_ID,
        price: FEE,
        startPrice: 500_000,
        bidCount: 3,
        distinctBidders: 2,
        sellerTeamName: 'Seller FC',
        buyerTeamName: 'Buyer FC',
        positionGroup: 'OUT',
      });
      expect(sales[0].topSkills).toHaveLength(4);
      expect(sales[0].excluded).toBe(false);
    });

    it('keeps but excludes a sale between clubs that keep trading with each other', async () => {
      const { currentGameDay } = jest.requireActual('@goalxi/database');
      const today = currentGameDay();
      priorTrades = [
        { sellerTeamId: BUYER, buyerTeamId: SELLER, gameDay: today - 3 },
        { sellerTeamId: SELLER, buyerTeamId: BUYER, gameDay: today - 10 },
      ];
      await processor.process(job());
      const sales = savedSales();
      expect(sales).toHaveLength(1);
      expect(sales[0].excluded).toBe(true);
    });

    it('does not record buyouts (D3)', async () => {
      await processor.process(job({ type: 'BUYOUT' }));
      expect(savedSales()).toHaveLength(0);
    });

    it('writes nothing when settlement rolls back', async () => {
      settlementError = new Error('boom');
      await expect(processor.process(job())).rejects.toThrow();
      expect(savedSales()).toHaveLength(0);
    });
  });
});

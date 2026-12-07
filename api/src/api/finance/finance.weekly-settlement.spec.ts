import {
  FanEntity,
  FinanceEntity,
  FinanceSeasonSummaryEntity,
  PlayerEntity,
  StadiumEntity,
  StaffEntity,
  StaffRole,
  TeamEntity,
  TransactionEntity,
  TransactionType,
} from '@goalxi/database';
import { LOGGER_SERVICE } from '@goalxi/logger';
import { Test, TestingModule } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { FinanceService } from './finance.service';

/**
 * Weekly settlement once wrote five ledger rows and mutated the balance
 * in memory with no idempotency guard and no debt-floor handling.
 *
 * Two failures followed from that:
 *  - re-running a settled week (manual retry, reconciliation, duplicate
 *    cron) paid sponsorship and charged wages a second time — the only
 *    defence was the BullMQ `jobId`, which `removeOnComplete` deletes;
 *  - a club at the -1,000,000 CHECK floor failed the whole settlement on
 *    the first over-budget debit, rolling the sponsorship income back
 *    with it, so every retry failed the same way.
 *
 * These tests pin the receipts: a committed SPONSORSHIP row means
 * "already settled", and expenses are truncated to the floor instead of
 * failing the week.
 */
describe('FinanceService — weekly settlement', () => {
  let service: FinanceService;
  let logger: { log: jest.Mock; warn: jest.Mock; error: jest.Mock };
  let finance: { teamId: number; balance: number };
  let financeRepo: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let transactionRepo: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let teamRepo: { findOne: jest.Mock };
  let fanRepo: { findOne: jest.Mock };
  let staffRepo: { find: jest.Mock };
  let stadiumRepo: { findOne: jest.Mock };
  let academyRepo: { findOne: jest.Mock };
  let playerRepo: { find: jest.Mock };
  let manager: { getRepository: jest.Mock };

  const ledgerRows = () =>
    transactionRepo.create.mock.calls.map(([row]: any[]) => row);

  beforeEach(async () => {
    finance = { teamId: 1, balance: 0 };

    financeRepo = {
      findOne: jest.fn(async () => finance),
      create: jest.fn((row: any) => row),
      save: jest.fn(async (row: any) => row),
    };
    transactionRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((row: any) => row),
      save: jest.fn(async (row: any) => row),
    };
    teamRepo = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 1, league: { tier: 4 } }),
    };
    fanRepo = { findOne: jest.fn().mockResolvedValue({ totalFans: 10_000 }) };
    staffRepo = { find: jest.fn().mockResolvedValue([]) };
    stadiumRepo = { findOne: jest.fn().mockResolvedValue(null) };
    academyRepo = { findOne: jest.fn().mockResolvedValue({ id: 1, teamId: 1 }) };
    playerRepo = {
      find: jest.fn().mockResolvedValue([{ currentWage: 10_000 }]),
    };

    manager = {
      getRepository: jest.fn((entity: any) => {
        switch (entity?.name) {
          case 'FinanceEntity':
            return financeRepo;
          case 'TransactionEntity':
            return transactionRepo;
          case 'TeamEntity':
            return teamRepo;
          case 'FanEntity':
            return fanRepo;
          case 'StaffEntity':
            return staffRepo;
          case 'StadiumEntity':
            return stadiumRepo;
          case 'TeamAcademyEntity':
            return academyRepo;
          case 'PlayerEntity':
            return playerRepo;
          default:
            throw new Error(`unmocked ${entity?.name}`);
        }
      }),
    };

    logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FinanceService,
        { provide: LOGGER_SERVICE, useValue: logger },
        {
          provide: getDataSourceToken(),
          useValue: { transaction: jest.fn() },
        },
        { provide: getRepositoryToken(FinanceEntity), useValue: {} },
        { provide: getRepositoryToken(TransactionEntity), useValue: {} },
        { provide: getRepositoryToken(TeamEntity), useValue: {} },
        { provide: getRepositoryToken(FanEntity), useValue: {} },
        { provide: getRepositoryToken(StadiumEntity), useValue: {} },
        { provide: getRepositoryToken(StaffEntity), useValue: {} },
        { provide: getRepositoryToken(PlayerEntity), useValue: {} },
        { provide: getRepositoryToken(FinanceSeasonSummaryEntity), useValue: {} },
      ],
    }).compile();

    service = module.get<FinanceService>(FinanceService);
  });

  const settle = (season = 1, week = 7) =>
    service.processWeeklySettlementAtomic(
      1,
      season,
      week,
      manager as any,
    );

  it('does not settle an already-settled week twice', async () => {
    finance.balance = 1_000_000;
    transactionRepo.findOne.mockResolvedValue({ id: '1' });

    await settle();

    expect(transactionRepo.findOne).toHaveBeenCalledWith({
      where: {
        teamId: 1,
        season: 1,
        week: 7,
        type: TransactionType.SPONSORSHIP,
      },
    });
    expect(transactionRepo.save).not.toHaveBeenCalled();
    expect(financeRepo.save).not.toHaveBeenCalled();
    expect(finance.balance).toBe(1_000_000);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('already settled'),
    );
  });

  it('credits sponsorship and charges the full expense block when academy is active', async () => {
    finance.balance = 1_000_000;

    await settle();

    // Tier 4 league retainer at 10,000 fans (no Marketing Director) = 164,600.
    // Players 10,000 + youth 25,000 are within headroom, so both are charged.
    expect(finance.balance).toBe(1_129_600);
    expect(ledgerRows()).toEqual([
      expect.objectContaining({
        type: TransactionType.SPONSORSHIP,
        amount: 164_600,
        season: 1,
        week: 7,
      }),
      expect.objectContaining({
        type: TransactionType.WAGES,
        amount: -10_000,
        week: 7,
      }),
      expect.objectContaining({
        type: TransactionType.YOUTH_TEAM,
        amount: -25_000,
        week: 7,
      }),
    ]);
  });

  it('applies active Marketing Director +4%/level bonus to weekly sponsorship', async () => {
    finance.balance = 1_000_000;
    staffRepo.find.mockResolvedValueOnce([
      {
        id: 42,
        name: 'Lin Zhang',
        role: StaffRole.FINANCE_DIRECTOR,
        level: 5,
        salary: 80_000,
        isActive: true,
      },
    ]);

    await settle();

    // Tier 4 @ 10k fans with Lv5 Marketing Director (+20%): floor100(164,600 * 1.2) = 197,500
    // Expenses: player 10,000 + staff 80,000 + youth 25,000 = 115,000 -> net +82,500
    expect(finance.balance).toBe(1_082_500);
    expect(ledgerRows()[0]).toEqual(
      expect.objectContaining({
        type: TransactionType.SPONSORSHIP,
        amount: 197_500,
        description: expect.stringContaining('Marketing Director Lv.5 +20%'),
      }),
    );
  });

  it('skips youth team operating cost when the club has no founded academy', async () => {
    finance.balance = 1_000_000;
    academyRepo.findOne.mockResolvedValueOnce(null);

    await settle();

    // +164,600 sponsorship - 10,000 wages = +154,600 (no -25,000 youth charge)
    expect(finance.balance).toBe(1_154_600);
    expect(ledgerRows().map((r: any) => r.type)).toEqual([
      TransactionType.SPONSORSHIP,
      TransactionType.WAGES,
    ]);
  });

  it('caps expenses at the debt floor instead of failing the week', async () => {
    // 1,000,000 below zero in debt is impossible (the floor is -1,000,000),
    // but a club can be pinned one step above it.
    finance.balance = -999_000;
    playerRepo.find.mockResolvedValue([{ currentWage: 200_000 }]);

    await settle();

    // -999,000 + 164,600 sponsorship = -834,400; headroom to the floor is
    // 165,600. Wages are charged first and truncated; youth is skipped.
    expect(finance.balance).toBe(-1_000_000);

    const rows = ledgerRows();
    expect(rows.map((r: any) => r.type)).toEqual([
      TransactionType.SPONSORSHIP,
      TransactionType.WAGES,
    ]);
    expect(rows[1]).toEqual(
      expect.objectContaining({
        amount: -165_600,
        description: expect.stringContaining('(capped at debt floor)'),
      }),
    );
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('capped expenses'),
    );
  });
});

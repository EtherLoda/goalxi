import { TransactionType } from '@goalxi/database';
import {
  FinanceSeasonSummaryService,
  buildSeasonSummaryRows,
} from './finance-season-summary.service';

describe('buildSeasonSummaryRows', () => {
  it('folds income and expense types into positive magnitudes', () => {
    const rows = buildSeasonSummaryRows([
      {
        teamId: 'team-1',
        season: 1,
        type: TransactionType.TICKET_INCOME,
        total: '1000',
      },
      {
        teamId: 'team-1',
        season: 1,
        type: TransactionType.SPONSORSHIP,
        total: '500',
      },
      {
        teamId: 'team-1',
        season: 1,
        type: TransactionType.WAGES,
        total: '-300',
      },
      {
        teamId: 'team-1',
        season: 1,
        type: TransactionType.STAFF_EXPENSES,
        total: '-50',
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      teamId: 'team-1',
      season: 1,
      ticketIncome: 1000,
      sponsorship: 500,
      wages: 300,
      staffExpenses: 50,
      totalIncome: 1500,
      totalExpense: 350,
      net: 1150,
    });
  });

  it('splits the same season across teams and keeps seasons separate', () => {
    const rows = buildSeasonSummaryRows([
      {
        teamId: 'team-1',
        season: 1,
        type: TransactionType.PRIZE_MONEY,
        total: '6000000',
      },
      {
        teamId: 'team-1',
        season: 2,
        type: TransactionType.PRIZE_MONEY,
        total: '3600000',
      },
      {
        teamId: 'team-2',
        season: 1,
        type: TransactionType.TRANSFER_IN,
        total: '200000',
      },
    ]);

    expect(rows).toHaveLength(3);
    const team1Season2 = rows.find(
      (row) => row.teamId === 'team-1' && row.season === 2,
    );
    expect(team1Season2?.net).toBe(3600000);
  });

  it('clamps mis-signed and unknown types instead of leaking them', () => {
    const rows = buildSeasonSummaryRows([
      {
        teamId: 'team-1',
        season: 1,
        type: TransactionType.OTHER_EXPENSE,
        total: '250',
      },
      {
        teamId: 'team-1',
        season: 1,
        type: TransactionType.OTHER_INCOME,
        total: '-100',
      },
      {
        teamId: 'team-1',
        season: 1,
        type: 'NOT_A_REAL_TYPE' as TransactionType,
        total: '999',
      },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0].otherExpense).toBe(0);
    expect(rows[0].otherIncome).toBe(0);
    expect(rows[0].totalIncome).toBe(0);
    expect(rows[0].totalExpense).toBe(0);
    expect(rows[0].net).toBe(0);
  });
});

describe('FinanceSeasonSummaryService', () => {
  const logger = {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  };

  const makeQb = (raw: unknown[]) => ({
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    addGroupBy: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue(raw),
  });

  const makeService = (qb: unknown) => {
    const transactionRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(qb),
    };
    const summaryRepo = { upsert: jest.fn().mockResolvedValue(undefined) };
    const service = new FinanceSeasonSummaryService(
      logger as never,
      transactionRepo as never,
      summaryRepo as never,
    );
    return { service, transactionRepo, summaryRepo };
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('aggregates seasons up to and including the completed season', async () => {
    const qb = makeQb([
      {
        teamId: 'team-1',
        season: 2,
        type: TransactionType.TICKET_INCOME,
        total: '400',
      },
      {
        teamId: 'team-1',
        season: 2,
        type: TransactionType.WAGES,
        total: '-100',
      },
    ]);
    const { service, transactionRepo, summaryRepo } = makeService(qb);

    const count = await service.generateForCompletedSeasons(3);

    expect(count).toBe(1);
    expect(transactionRepo.createQueryBuilder).toHaveBeenCalledWith('tx');
    expect(qb.where).toHaveBeenCalledWith('tx.season <= :completedSeason', {
      completedSeason: 3,
    });
    expect(summaryRepo.upsert).toHaveBeenCalledTimes(1);
    const [rows, conflictPaths] = summaryRepo.upsert.mock.calls[0];
    expect(conflictPaths).toEqual(['teamId', 'season']);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      teamId: 'team-1',
      season: 2,
      totalIncome: 400,
      totalExpense: 100,
      net: 300,
    });
    expect(rows[0].generatedAt).toBeInstanceOf(Date);
  });

  it('is a no-op when there is no completed season yet', async () => {
    const qb = makeQb([]);
    const { service, transactionRepo, summaryRepo } = makeService(qb);

    await expect(service.generateForCompletedSeasons(0)).resolves.toBe(0);
    expect(transactionRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(summaryRepo.upsert).not.toHaveBeenCalled();
  });

  it('is idempotent on the (teamId, season) key', async () => {
    const raw = [
      {
        teamId: 'team-1',
        season: 1,
        type: TransactionType.SPONSORSHIP,
        total: '80000',
      },
    ];
    const qb = makeQb(raw);
    const { service, summaryRepo } = makeService(qb);

    await service.generateForCompletedSeasons(1);
    await service.generateForCompletedSeasons(1);

    expect(summaryRepo.upsert).toHaveBeenCalledTimes(2);
    for (const [rows, conflictPaths] of summaryRepo.upsert.mock.calls) {
      expect(conflictPaths).toEqual(['teamId', 'season']);
      expect(rows[0]).toMatchObject({ teamId: 'team-1', season: 1 });
    }
  });
});

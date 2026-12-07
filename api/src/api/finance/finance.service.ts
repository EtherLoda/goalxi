import { Uuid } from '@/common/types/common.type';
import {
  calculateWeeklySponsorship,
  FanEntity,
  FINANCE_BALANCE_FLOOR,
  FINANCE_CONSTANTS,
  FinanceEntity,
  FinanceSeasonSummaryEntity,
  PlayerEntity,
  StadiumEntity,
  StaffEntity,
  StaffRole,
  TeamAcademyEntity,
  TeamEntity,
  TransactionEntity,
  TransactionType,
} from '@goalxi/database';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';

/**
 * Result of one weekly settlement. The bankruptcy evaluator needs
 * `capped`/`expensesDue`/`expensesPaid` to distinguish "made payroll" from
 * "the debt floor swallowed the rest of the wage bill".
 */
export interface WeeklySettlementResult {
  balance: number;
  sponsorship: number;
  expensesDue: number;
  expensesPaid: number;
  capped: boolean;
  alreadySettled: boolean;
  userId?: string | null;
  isBot?: boolean;
  tier?: number;
  fanCount?: number;
}

@Injectable()
export class FinanceService {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(FinanceEntity)
    private readonly financeRepo: Repository<FinanceEntity>,
    @InjectRepository(TransactionEntity)
    private readonly transactionRepo: Repository<TransactionEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepo: Repository<TeamEntity>,
    @InjectRepository(FanEntity)
    private readonly fanRepo: Repository<FanEntity>,
    @InjectRepository(StadiumEntity)
    private readonly stadiumRepo: Repository<StadiumEntity>,
    @InjectRepository(StaffEntity)
    private readonly staffRepo: Repository<StaffEntity>,
    @InjectRepository(PlayerEntity)
    private readonly playerRepo: Repository<PlayerEntity>,
    @InjectRepository(FinanceSeasonSummaryEntity)
    private readonly seasonSummaryRepo: Repository<FinanceSeasonSummaryEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async createWallet(teamId: number): Promise<FinanceEntity> {
    this.logger.log(
      `[Finance] createWallet teamId=${teamId} initialBalance=100000`,
    );
    const finance = new FinanceEntity({
      teamId,
      balance: 100000, // Default starting budget
    });
    return this.financeRepo.save(finance);
  }

  async getBalance(teamId: number): Promise<number> {
    const finance = await this.financeRepo.findOneBy({ teamId });
    if (!finance) {
      throw new NotFoundException(
        `Finance record not found for team ${teamId}`,
      );
    }
    return finance.balance;
  }

  async getBalanceByUserId(userId: Uuid): Promise<{
    balance: number;
    lockedCash: number;
    financialStatus: string;
    floorWeeks: number;
  }> {
    const finance = await this.financeRepo.findOne({
      where: { team: { userId } },
      relations: ['team'],
    });
    if (!finance) {
      throw new NotFoundException(
        `Finance record not found for user ${userId}`,
      );
    }
    return {
      balance: finance.balance,
      lockedCash: finance.team?.lockedCash ?? 0,
      financialStatus: finance.team?.financialStatus ?? 'healthy',
      floorWeeks: finance.team?.floorWeeks ?? 0,
    };
  }

  async processTransaction(
    teamId: number,
    amount: number,
    type: TransactionType,
    season: number,
    week: number,
    description?: string,
    relatedId?: string | number,
  ): Promise<TransactionEntity> {
    this.logger.log(
      `[Finance] processTransaction teamId=${teamId} amount=${amount} type=${type} season=${season} week=${week}`,
    );
    return this.dataSource.transaction(async (manager) => {
      const financeRepo = manager.getRepository(FinanceEntity);
      const transactionRepo = manager.getRepository(TransactionEntity);

      // Read the balance under a WRITE lock.
      //
      // This read-modify-write was NOT locked. `processTransaction` is
      // the settlement path for several concurrent flows — auction
      // payouts (`auction.service.ts`), stadium completion, league prize
      // money — and two of them can credit the same club at the same
      // moment. Both read the same `balance`, both compute
      // `balance + amount`, both write: one increment is silently lost.
      //
      // Being inside a transaction does not prevent this. At READ
      // COMMITTED (Postgres' default, and TypeORM's default) each
      // statement sees a fresh snapshot, so the second `save` simply
      // overwrites the first with a value computed from a stale read.
      //
      // The same operation is written correctly elsewhere in the repo:
      // `league-award.service.ts` `addPrizeToTeam` and
      // `auction.service.ts` both use `lock: { mode:
      // 'pessimistic_write' }`. This was the third spelling of the same
      // read-modify-write.
      const finance = await financeRepo.findOne({
        where: { teamId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!finance) {
        throw new NotFoundException(
          `Finance record not found for team ${teamId}`,
        );
      }

      // Debt floor.
      //
      // The DB has a CHECK (`balance >= -1000000`) but nothing above it
      // pre-checked, so crossing the floor surfaced as a raw
      // `QueryFailedError` — a 500 the caller cannot act on. Reject
      // before any write so the transaction has nothing to roll back and
      // the API returns a proper 400.
      if (finance.balance + amount < FINANCE_BALANCE_FLOOR) {
        throw new BadRequestException(
          `Transaction rejected: balance would drop below the debt floor of ${FINANCE_BALANCE_FLOOR.toLocaleString()}`,
        );
      }

      // Update FinanceEntity.balance
      finance.balance += amount;
      await financeRepo.save(finance);

      // Create transaction record
      const transaction = manager.create(TransactionEntity, {
        teamId,
        amount,
        type,
        season,
        week,
        description,
        relatedId: relatedId !== undefined ? String(relatedId) : undefined,
      });
      const saved = await transactionRepo.save(transaction);

      this.logger.log(
        `[Finance] processTransaction done teamId=${teamId} newBalance=${finance.balance}`,
      );

      return saved;
    });
  }

  async getTransactions(
    teamId: number,
    season?: number,
  ): Promise<TransactionEntity[]> {
    const query = { teamId } as any;
    if (season) {
      query.season = season;
    }
    return this.transactionRepo.find({
      where: query,
      order: { createdAt: 'DESC' },
    });
  }

  async getTransactionsByUserId(
    userId: Uuid,
    season?: number,
    type?: TransactionType,
  ): Promise<TransactionEntity[]> {
    const query = { team: { userId } } as any;
    if (season) {
      query.season = season;
    }
    if (type) {
      query.type = type;
    }
    return this.transactionRepo.find({
      where: query,
      relations: ['team'],
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * "Did this exact ledger row already land?" probe.
   *
   * Used by match completion to keep ticket income retry-safe: the
   * match's `settled_at` receipt is stamped AFTER revenue is credited,
   * so a crash between the two re-runs completion. The ledger row's
   * `relatedId` is the match id, which makes it a durable receipt.
   */
  async hasTransaction(
    teamId: number,
    type: TransactionType,
    relatedId: string | number,
  ): Promise<boolean> {
    const existing = await this.transactionRepo.findOne({
      where: { teamId, type, relatedId: String(relatedId) },
    });
    return existing !== null;
  }

  /**
   * Completed-season summaries for the current user's club.
   *
   * There is one row per finished season and none for the season in
   * progress, so the history page cannot accidentally show the current
   * season (the ledger-derived version did).
   */
  async getSeasonSummariesByUserId(
    userId: Uuid,
  ): Promise<FinanceSeasonSummaryEntity[]> {
    return this.seasonSummaryRepo.find({
      where: { team: { userId } },
      relations: ['team'],
      order: { season: 'DESC' },
    });
  }

  async getSeasonalStats(teamId: number, season: number) {
    const transactions = await this.transactionRepo.find({
      where: { teamId, season },
    });

    const stats = {
      season,
      totalIncome: 0,
      totalExpense: 0,
      breakdown: {} as Record<TransactionType, number>,
    };

    for (const tx of transactions) {
      if (tx.amount > 0) {
        stats.totalIncome += tx.amount;
      } else {
        stats.totalExpense += Math.abs(tx.amount);
      }

      if (!stats.breakdown[tx.type]) {
        stats.breakdown[tx.type] = 0;
      }
      stats.breakdown[tx.type] += tx.amount;
    }

    return stats;
  }

  /**
   * Process weekly settlement for a team.
   *
   * This is the queue-worker entry point: it opens its own transaction
   * and delegates to `processWeeklySettlementAtomic` so the entire
   * sponsorship / wage / youth / stadium block is one DB commit.
   *
   * For callers already inside a transaction (e.g. another service
   * that wants weekly settlement to roll back atomically with its
   * own writes), call `processWeeklySettlementAtomic` directly with
   * the existing `EntityManager`.
   */
  async processWeeklySettlement(
    teamId: number,
    season: number,
    week: number,
  ): Promise<WeeklySettlementResult> {
    return this.dataSource.transaction(async (manager) =>
      this.processWeeklySettlementAtomic(teamId, season, week, manager),
    );
  }

  /**
   * Process weekly settlement for a team - atomic version
   * Uses provided EntityManager so all operations are in a single transaction
   * Includes: sponsorship (基础值 × 2 × √(球迷数/1万)), staff wages, youth team cost, stadium maintenance
   */
  async processWeeklySettlementAtomic(
    teamId: number,
    season: number,
    week: number,
    manager: EntityManager,
  ): Promise<WeeklySettlementResult> {
    this.logger.log(
      `[Finance] weeklySettlement start teamId=${teamId} season=${season} week=${week}`,
    );

    const team = await manager.getRepository(TeamEntity).findOne({
      where: { id: teamId },
      relations: ['league'],
    });
    if (!team) {
      throw new NotFoundException(`Team not found: ${teamId}`);
    }

    const tier = team.league?.tier || 4;
    const financeRepo = manager.getRepository(FinanceEntity);
    const transactionRepo = manager.getRepository(TransactionEntity);

    // Get or create finance record.
    //
    // Locked for the same reason as `processTransaction`: the five
    // blocks below accumulate `finance.balance` IN MEMORY (one
    // sponsorship add, four expense subtracts) and write once at the
    // end. Without a row lock that is a wide read-modify-write window —
    // two settlements for the same club overlap and one set of expenses
    // vanishes. This is the same bug `processTransaction` had.
    //
    // The create branch cannot be locked (no row exists yet), but
    // `finance.team_id` carries `UNIQUE ("team_id")`, so a concurrent
    // first-time settlement fails on the constraint and rolls back
    // rather than inserting a duplicate row.
    let finance = await financeRepo.findOne({
      where: { teamId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!finance) {
      finance = financeRepo.create({ teamId, balance: 100000 });
      finance = await financeRepo.save(finance);
    }

    // Idempotency guard.
    //
    // The BullMQ `jobId` is the only defence today, and it disappears
    // once `removeOnComplete` prunes the job — a manual retry, a
    // reconciliation pass or a duplicate cron on another instance would
    // then pay sponsorship and charge wages twice. The finance row is
    // locked above, so a committed SPONSORSHIP row for this exact
    // (season, week) is a reliable "already settled" receipt.
    const alreadySettled = await transactionRepo.findOne({
      where: {
        teamId,
        season,
        week,
        type: TransactionType.SPONSORSHIP,
      },
    });
    if (alreadySettled) {
      this.logger.warn(
        `[Finance] weeklySettlement skipped teamId=${teamId} season=${season} week=${week} — already settled`,
      );
      return {
        balance: finance.balance,
        sponsorship: 0,
        expensesDue: 0,
        expensesPaid: 0,
        capped: false,
        alreadySettled: true,
        userId: team.userId ?? null,
        isBot: Boolean(team.isBot),
        tier,
      };
    }

    const staffMembers = await manager.getRepository(StaffEntity).find({
      where: { teamId, isActive: true },
    });
    const marketingDirector = staffMembers.find(
      (s) => s.role === StaffRole.FINANCE_DIRECTOR,
    );
    const marketingDirectorLevel = marketingDirector?.level ?? 0;

    // Income: Sponsorship = floorTo100(retainer[tier] * fanLogMult * (1 + 0.04 * marketingLevel))
    const fan = await manager
      .getRepository(FanEntity)
      .findOne({ where: { teamId } });
    const fanCount = fan?.totalFans || 1000;
    const sponsorship = calculateWeeklySponsorship(
      tier,
      fanCount,
      marketingDirectorLevel,
    );

    // Collect the expense block BEFORE writing anything, so the debt
    // floor can be applied to it as one unit. Priority is contractual
    // first: player wages → staff wages → youth team → stadium upkeep.
    //
    // Settlement is an operating result, not a discretionary purchase:
    // income is always credited and expenses are charged only up to the
    // floor. Writing a partial row (instead of failing) keeps the ledger
    // equal to the balance delta, so `sum(transactions)` still
    // reconciles.
    const expenseRows: Array<{
      amount: number;
      type: TransactionType;
      description: string;
      relatedId?: string;
    }> = [];

    const players = await manager.getRepository(PlayerEntity).find({
      where: { teamId, isYouth: false },
    });
    if (players.length > 0) {
      const totalPlayerWages = players.reduce(
        (sum, player) => sum + (player.currentWage || 0),
        0,
      );
      if (totalPlayerWages > 0) {
        expenseRows.push({
          amount: totalPlayerWages,
          type: TransactionType.WAGES,
          description: `Weekly player wages (${players.length} players)`,
        });
      }
    }

    for (const staff of staffMembers) {
      // The contract salary is the source of truth shown on the staff
      // page and used by the termination-fee calculation. The level
      // table is legacy and must not disagree with the contract.
      const staffWage =
        staff.salary ||
        FINANCE_CONSTANTS.STAFF_WAGE[
          staff.level as keyof typeof FINANCE_CONSTANTS.STAFF_WAGE
        ] ||
        15000;
      expenseRows.push({
        amount: staffWage,
        type: TransactionType.STAFF_EXPENSES,
        description: `Weekly wage for ${staff.name} (${staff.role})`,
        relatedId: String(staff.id),
      });
    }

    // Only charge weekly youth academy operating cost when the club actually
    // has a founded academy — clubs that have not opened (or have closed) an
    // academy should not be billed for a nonexistent youth team.
    const academy = await manager
      .getRepository(TeamAcademyEntity)
      .findOne({ where: { teamId } });
    if (academy) {
      expenseRows.push({
        amount: FINANCE_CONSTANTS.YOUTH_TEAM_COST,
        type: TransactionType.YOUTH_TEAM,
        description: 'Weekly youth team operation',
      });
    }

    const stadium = await manager
      .getRepository(StadiumEntity)
      .findOne({ where: { teamId } });
    if (stadium?.isBuilt) {
      expenseRows.push({
        amount:
          stadium.capacity * FINANCE_CONSTANTS.STADIUM_MAINTENANCE_PER_SEAT,
        type: TransactionType.OTHER_EXPENSE,
        description: `Weekly stadium maintenance (${stadium.capacity} seats)`,
        relatedId: String(stadium.id),
      });
    }

    // Credit sponsorship first; it is never capped.
    const mktSuffix =
      marketingDirectorLevel > 0
        ? `, Marketing Director Lv.${marketingDirectorLevel} +${marketingDirectorLevel * 4}%`
        : '';
    const sponsorshipTx = transactionRepo.create({
      teamId,
      amount: sponsorship,
      type: TransactionType.SPONSORSHIP,
      season,
      week,
      description: `Weekly sponsorship income (Tier ${tier}, ${fanCount} fans${mktSuffix})`,
    });
    finance.balance += sponsorship;
    await transactionRepo.save(sponsorshipTx);

    // Spend only what keeps the club at or above the debt floor.
    const totalExpenses = expenseRows.reduce((sum, row) => sum + row.amount, 0);
    const availableForExpenses = Math.max(
      0,
      finance.balance - FINANCE_BALANCE_FLOOR,
    );
    let remaining = availableForExpenses;
    let expensesPaid = 0;

    for (const row of expenseRows) {
      const charged = Math.min(row.amount, remaining);
      remaining -= charged;
      if (charged <= 0) {
        this.logger.warn(
          `[Finance] weeklySettlement skipped expense type=${row.type} teamId=${teamId} season=${season} week=${week} — debt floor reached`,
        );
        continue;
      }
      expensesPaid += charged;
      const expenseTx = transactionRepo.create({
        teamId,
        amount: -charged,
        type: row.type,
        season,
        week,
        description:
          charged < row.amount
            ? `${row.description} (capped at debt floor)`
            : row.description,
        relatedId: row.relatedId,
      });
      finance.balance -= charged;
      await transactionRepo.save(expenseTx);
    }

    if (totalExpenses > availableForExpenses) {
      this.logger.warn(
        `[Finance] weeklySettlement capped expenses teamId=${teamId} season=${season} week=${week} totalExpenses=${totalExpenses} available=${availableForExpenses}`,
      );
    }

    // Save final balance
    await financeRepo.save(finance);

    this.logger.log(
      `[Finance] weeklySettlement done teamId=${teamId} newBalance=${finance.balance}`,
    );

    return {
      balance: finance.balance,
      sponsorship,
      expensesDue: totalExpenses,
      expensesPaid,
      capped: totalExpenses > availableForExpenses,
      alreadySettled: false,
      userId: team.userId ?? null,
      isBot: Boolean(team.isBot),
      tier,
      fanCount,
    };
  }
}

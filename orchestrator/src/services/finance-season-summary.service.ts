import { Inject, Injectable } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  FinanceSeasonSummaryEntity,
  TransactionEntity,
  TransactionType,
} from '@goalxi/database';

/**
 * Columns that hold a single transaction type's positive magnitude.
 * Income types are stored as their positive sum, expense types as
 * `abs(sum(negative amounts))`.
 */
export type SummaryMagnitudeField =
  | 'ticketIncome'
  | 'sponsorship'
  | 'prizeMoney'
  | 'transferIn'
  | 'otherIncome'
  | 'wages'
  | 'staffExpenses'
  | 'youthTeam'
  | 'transferOut'
  | 'otherExpense';

const INCOME_FIELDS: Partial<Record<TransactionType, SummaryMagnitudeField>> = {
  [TransactionType.TICKET_INCOME]: 'ticketIncome',
  [TransactionType.SPONSORSHIP]: 'sponsorship',
  [TransactionType.PRIZE_MONEY]: 'prizeMoney',
  [TransactionType.TRANSFER_IN]: 'transferIn',
  [TransactionType.OTHER_INCOME]: 'otherIncome',
};

const EXPENSE_FIELDS: Partial<Record<TransactionType, SummaryMagnitudeField>> =
  {
    [TransactionType.WAGES]: 'wages',
    [TransactionType.STAFF_EXPENSES]: 'staffExpenses',
    [TransactionType.YOUTH_TEAM]: 'youthTeam',
    [TransactionType.TRANSFER_OUT]: 'transferOut',
    [TransactionType.OTHER_EXPENSE]: 'otherExpense',
  };

const INCOME_FIELD_LIST: SummaryMagnitudeField[] = [
  'ticketIncome',
  'sponsorship',
  'prizeMoney',
  'transferIn',
  'otherIncome',
];

const EXPENSE_FIELD_LIST: SummaryMagnitudeField[] = [
  'wages',
  'staffExpenses',
  'youthTeam',
  'transferOut',
  'otherExpense',
];

const ALL_FIELD_LIST: SummaryMagnitudeField[] = [
  ...INCOME_FIELD_LIST,
  ...EXPENSE_FIELD_LIST,
];

/** Raw `SUM(amount) GROUP BY team_id, season, type` row from Postgres. */
export interface RawSeasonTypeTotal {
  teamId: number | string;
  season: number | string;
  type: TransactionType;
  total: number | string;
}

export interface SeasonSummaryRow {
  teamId: number;
  season: number;
  totalIncome: number;
  totalExpense: number;
  net: number;
  ticketIncome: number;
  sponsorship: number;
  prizeMoney: number;
  transferIn: number;
  otherIncome: number;
  wages: number;
  staffExpenses: number;
  youthTeam: number;
  transferOut: number;
  otherExpense: number;
}

function emptyMagnitudes(): Record<SummaryMagnitudeField, number> {
  return {
    ticketIncome: 0,
    sponsorship: 0,
    prizeMoney: 0,
    transferIn: 0,
    otherIncome: 0,
    wages: 0,
    staffExpenses: 0,
    youthTeam: 0,
    transferOut: 0,
    otherExpense: 0,
  };
}

/**
 * Fold `(team, season, type) -> total` rows into one summary row per
 * `(team, season)`.
 *
 * Exported for unit tests: this is the whole sign/clamping policy, and
 * getting it wrong silently changes every history number. Unknown types are
 * ignored; negative values (a mis-signed refund, say) are clamped to 0 on
 * the magnitude columns so the "positive magnitude" invariant holds.
 */
export function buildSeasonSummaryRows(
  raw: RawSeasonTypeTotal[],
): SeasonSummaryRow[] {
  const grouped = new Map<
    string,
    {
      teamId: number;
      season: number;
      magnitudes: Record<SummaryMagnitudeField, number>;
    }
  >();

  for (const row of raw) {
    const incomeField = INCOME_FIELDS[row.type];
    const expenseField = EXPENSE_FIELDS[row.type];
    if (incomeField == null && expenseField == null) {
      continue;
    }

    const amount = Number(row.total);
    const season = Number(row.season);
    if (!Number.isFinite(amount) || !Number.isFinite(season)) {
      continue;
    }

    const teamId = Number(row.teamId);
    const key = `${teamId}:${season}`;
    let bucket = grouped.get(key);
    if (bucket == null) {
      bucket = {
        teamId,
        season,
        magnitudes: emptyMagnitudes(),
      };
      grouped.set(key, bucket);
    }

    if (incomeField != null) {
      bucket.magnitudes[incomeField] += amount;
    } else if (expenseField != null) {
      bucket.magnitudes[expenseField] += -amount;
    }
  }

  const rows: SeasonSummaryRow[] = [];
  for (const bucket of grouped.values()) {
    const magnitudes = emptyMagnitudes();
    for (const field of ALL_FIELD_LIST) {
      magnitudes[field] = Math.max(0, Math.round(bucket.magnitudes[field]));
    }

    const totalIncome = INCOME_FIELD_LIST.reduce(
      (sum, field) => sum + magnitudes[field],
      0,
    );
    const totalExpense = EXPENSE_FIELD_LIST.reduce(
      (sum, field) => sum + magnitudes[field],
      0,
    );

    rows.push({
      teamId: bucket.teamId,
      season: bucket.season,
      totalIncome,
      totalExpense,
      net: totalIncome - totalExpense,
      ...magnitudes,
    });
  }

  return rows;
}

const UPSERT_CHUNK = 500;

/**
 * Materializes completed-season financial summaries.
 *
 * Called from the season-start transition: at that point the season just
 * before the current one has finished, its week-11 settlements and prize
 * money have landed, and its ledger is final. `completedSeason` is
 * inclusive, so the same call also backfills every older season that has
 * no summary yet (for example the seasons that finished before this
 * feature shipped).
 *
 * The upsert key is `(team_id, season)`, so an accidental re-run rewrites
 * identical rows instead of duplicating them.
 */
@Injectable()
export class FinanceSeasonSummaryService {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(TransactionEntity)
    private readonly transactionRepo: Repository<TransactionEntity>,
    @InjectRepository(FinanceSeasonSummaryEntity)
    private readonly summaryRepo: Repository<FinanceSeasonSummaryEntity>,
  ) {}

  /**
   * Number of materialized team-season rows. The weekly finance cron uses
   * this as a one-shot bootstrap guard for worlds whose earlier seasons
   * finished before summaries existed.
   */
  async countSummaries(): Promise<number> {
    return this.summaryRepo.count();
  }

  async generateForCompletedSeasons(completedSeason: number): Promise<number> {
    if (!Number.isFinite(completedSeason) || completedSeason < 1) {
      return 0;
    }

    const raw = await this.transactionRepo
      .createQueryBuilder('tx')
      .select('tx.team_id', 'teamId')
      .addSelect('tx.season', 'season')
      .addSelect('tx.type', 'type')
      .addSelect('SUM(tx.amount)', 'total')
      .where('tx.season <= :completedSeason', { completedSeason })
      .groupBy('tx.team_id')
      .addGroupBy('tx.season')
      .addGroupBy('tx.type')
      .getRawMany<RawSeasonTypeTotal>();

    const rows = buildSeasonSummaryRows(raw).map((row) => ({
      ...row,
      generatedAt: new Date(),
    }));

    if (rows.length === 0) {
      this.logger.info(
        `[FinanceSeasonSummary] No transactions found for seasons <= ${completedSeason}`,
      );
      return 0;
    }

    for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
      await this.summaryRepo.upsert(rows.slice(i, i + UPSERT_CHUNK), [
        'teamId',
        'season',
      ]);
    }

    this.logger.info(
      `[FinanceSeasonSummary] Upserted ${rows.length} team-season summaries for seasons <= ${completedSeason}`,
    );
    return rows.length;
  }
}

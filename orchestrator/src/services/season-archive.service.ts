import { Injectable, Inject, Optional } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  LeagueEntity,
  PlayerCompetitionStatsEntity,
  TransactionEntity,
  PlayerEventEntity,
  LeagueStandingEntity,
  ArchivedSeasonResultEntity,
  ArchivedPlayerCompetitionStatsEntity,
  ArchivedTransactionEntity,
  ArchivedPlayerEventEntity,
} from '@goalxi/database';

export interface ArchiveSummary {
  season: number;
  seasonResultCount: number;
  playerStatsCount: number;
  transactionCount: number;
  playerEventCount: number;
}

/**
 * Rows per INSERT statement when archiving.
 *
 * PostgreSQL's wire protocol caps a single statement at **65535 bind
 * parameters**. TypeORM's `insert(array)` emits ONE
 * `INSERT ... VALUES (...),(...),...` statement, so the row ceiling is
 * `65535 / columnCount`:
 *
 *   archived_season_result          16 cols → ~4,095 rows
 *   archived_player_competition_stats 13 cols → ~5,041 rows
 *   archived_transaction              8 cols → ~8,191 rows
 *   archived_player_event            10 cols → ~6,553 rows
 *
 * Real per-season volumes blow through all of them: ~21,760 players
 * write a `player_competition_stats` row each, and the transaction
 * ledger carries sponsorship + wages + staff + youth + stadium +
 * ticket-income entries for 1,360 teams over 16 weeks (easily
 * 200k-400k rows).
 *
 * 500 is comfortably under every ceiling while keeping the statement
 * count low (a 300k-row archive is 600 statements). Matches the
 * `BATCH_CHUNK_SIZE` pattern already used in
 * `bootstrap/generators/team.generator.ts`.
 */
const ARCHIVE_INSERT_CHUNK = 500;

/**
 * Insert in chunks so a large archive cannot exceed PostgreSQL's
 * 65535 bind-parameter limit on a single statement.
 */
async function insertChunked<T>(
  repo: { insert: (rows: T[]) => Promise<unknown> },
  rows: T[],
  chunkSize: number = ARCHIVE_INSERT_CHUNK,
): Promise<void> {
  for (let i = 0; i < rows.length; i += chunkSize) {
    await repo.insert(rows.slice(i, i + chunkSize));
  }
}

@Injectable()
export class SeasonArchiveService {
  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectRepository(PlayerCompetitionStatsEntity)
    private readonly playerStatsRepo: Repository<PlayerCompetitionStatsEntity>,
    @InjectRepository(TransactionEntity)
    private readonly transactionRepo: Repository<TransactionEntity>,
    @InjectRepository(PlayerEventEntity)
    private readonly playerEventRepo: Repository<PlayerEventEntity>,
    @InjectRepository(LeagueStandingEntity)
    private readonly standingRepo: Repository<LeagueStandingEntity>,
    @InjectRepository(ArchivedSeasonResultEntity)
    private readonly archivedSeasonResultRepo: Repository<ArchivedSeasonResultEntity>,
    @InjectRepository(ArchivedPlayerCompetitionStatsEntity)
    private readonly archivedPlayerStatsRepo: Repository<ArchivedPlayerCompetitionStatsEntity>,
    @InjectRepository(ArchivedTransactionEntity)
    private readonly archivedTransactionRepo: Repository<ArchivedTransactionEntity>,
    @InjectRepository(ArchivedPlayerEventEntity)
    private readonly archivedPlayerEventRepo: Repository<ArchivedPlayerEventEntity>,
    @Optional()
    @InjectRepository(LeagueEntity)
    private readonly leagueRepo?: Repository<LeagueEntity>,
  ) {}

  /**
   * Archive all data for a completed season
   * Called during season transition (checkAndProcessSeasonStart)
   *
   * ## Idempotency
   *
   * The four `archived_*` tables have NO unique constraints (see
   * migration 1700000000009) — only non-unique indexes. So a re-run
   * appends an exact duplicate copy of the whole season.
   *
   * That matters because `SeasonTransitionService.checkAndProcessSeasonStart`
   * logs and rethrows on failure: if step 4 (schedule generation) throws
   * after steps 1-3 committed, the next week's cron re-runs this method
   * and appends another full copy. The `season-results` guard below makes
   * that harmless.
   */
  async archiveSeason(season: number): Promise<ArchiveSummary> {
    this.logger.info(
      `[SeasonArchive] Starting archive process for Season ${season}`,
    );

    const summary: ArchiveSummary = {
      season,
      seasonResultCount: 0,
      playerStatsCount: 0,
      transactionCount: 0,
      playerEventCount: 0,
    };

    // Guard: `archived_season_result` is written first and is the
    // cheapest signal that this season has already been archived. Its
    // `(season, ...)` index makes the count cheap.
    const alreadyArchived = await this.archivedSeasonResultRepo.count({
      where: { season },
    });
    if (alreadyArchived > 0) {
      this.logger.warn(
        `[SeasonArchive] Season ${season} already has ${alreadyArchived} archived season result(s) — skipping archive to avoid duplicating rows`,
      );
      return summary;
    }

    // 1. Archive season results with FULL stats
    summary.seasonResultCount = await this.archiveSeasonResults(season);

    // 2. Archive player competition stats
    summary.playerStatsCount = await this.archivePlayerCompetitionStats(season);

    // 3. Archive transactions
    summary.transactionCount = await this.archiveTransactions(season);

    // 4. Archive player events
    summary.playerEventCount = await this.archivePlayerEvents(season);

    this.logger.info(
      `[SeasonArchive] Archive complete for Season ${season}: ${JSON.stringify(summary)}`,
    );
    return summary;
  }

  /**
   * Archive season results - captures FULL stats from LeagueStandingEntity
   */
  private async archiveSeasonResults(season: number): Promise<number> {
    const standings = await this.standingRepo.find({
      where: { season },
      relations: ['team', 'league'],
    });

    if (standings.length === 0) {
      this.logger.warn(
        `[SeasonArchive] No standings found for Season ${season}`,
      );
      return 0;
    }

    // Build leagueId → tier map so we can compare each team's previous-season
    // tier (`standing.league.tier`) against its post-promotion/relegation tier
    // (`team.leagueId`). This accurately captures BOTH direct and playoff
    // promotions/relegations and never falsely marks L1 #1 as promoted or L4
    // #13-16 as relegated.
    const tierByLeagueId = new Map<number, number>();
    if (this.leagueRepo) {
      const leagues = await this.leagueRepo.find({ select: ['id', 'tier'] });
      for (const l of leagues) {
        tierByLeagueId.set(l.id, l.tier);
      }
    }
    for (const s of standings) {
      if (s.league && typeof s.league.tier === 'number') {
        tierByLeagueId.set(s.leagueId, s.league.tier);
      }
    }

    const archivedRecords = standings.map((standing) => {
      const league = standing.league as LeagueEntity | undefined;
      const oldTier = league?.tier ?? tierByLeagueId.get(standing.leagueId);
      const newLeagueId = standing.team?.leagueId;
      const newTier =
        newLeagueId != null ? tierByLeagueId.get(newLeagueId) : undefined;

      let promoted: boolean;
      let relegated: boolean;
      if (oldTier != null && newTier != null) {
        promoted = newTier < oldTier;
        relegated = newTier > oldTier;
      } else {
        // Fallback when league tiers or post-swap team.leagueId are absent in
        // minimal unit-test fixtures: guard top-tier promotion.
        promoted =
          (oldTier == null || oldTier > 1) &&
          standing.position >= 1 &&
          standing.position <= (league?.promotionSlots ?? 0);
        relegated =
          league?.maxTeams != null &&
          league?.relegationSlots != null &&
          standing.position >= league.maxTeams - league.relegationSlots + 1;
      }

      return this.archivedSeasonResultRepo.create({
        teamId: standing.teamId,
        leagueId: standing.leagueId,
        season,
        finalPosition: standing.position,
        points: standing.points,
        wins: standing.wins,
        draws: standing.draws,
        losses: standing.losses,
        goalsFor: standing.goalsFor,
        goalsAgainst: standing.goalsAgainst,
        goalDifference: standing.goalDifference,
        promoted,
        relegated,
        archivedAt: new Date(),
      });
    });

    await insertChunked(this.archivedSeasonResultRepo, archivedRecords);
    this.logger.info(
      `[SeasonArchive] Archived ${archivedRecords.length} season results`,
    );
    return archivedRecords.length;
  }

  /**
   * Archive player competition stats for a season
   */
  private async archivePlayerCompetitionStats(season: number): Promise<number> {
    const stats = await this.playerStatsRepo.find({ where: { season } });

    if (stats.length === 0) {
      this.logger.warn(
        `[SeasonArchive] No player competition stats found for Season ${season}`,
      );
      return 0;
    }

    const archivedRecords = stats.map((s) =>
      this.archivedPlayerStatsRepo.create({
        playerId: s.playerId,
        leagueId: s.leagueId,
        season: s.season,
        goals: s.goals,
        assists: s.assists,
        tackles: s.tackles,
        yellowCards: s.yellowCards,
        redCards: s.redCards,
        starts: s.starts,
        substituteAppearances: s.substituteAppearances,
        appearances: s.appearances,
        archivedAt: new Date(),
      }),
    );

    await insertChunked(this.archivedPlayerStatsRepo, archivedRecords);
    this.logger.info(
      `[SeasonArchive] Archived ${archivedRecords.length} player competition stats`,
    );
    return archivedRecords.length;
  }

  /**
   * Archive transactions for a season
   */
  private async archiveTransactions(season: number): Promise<number> {
    const transactions = await this.transactionRepo.find({ where: { season } });

    if (transactions.length === 0) {
      this.logger.warn(
        `[SeasonArchive] No transactions found for Season ${season}`,
      );
      return 0;
    }

    const archivedRecords = transactions.map((t) =>
      this.archivedTransactionRepo.create({
        teamId: t.teamId,
        season: t.season,
        amount: t.amount,
        type: t.type,
        description: t.description,
        relatedId: t.relatedId,
        archivedAt: new Date(),
      }),
    );

    await insertChunked(this.archivedTransactionRepo, archivedRecords);
    this.logger.info(
      `[SeasonArchive] Archived ${archivedRecords.length} transactions`,
    );
    return archivedRecords.length;
  }

  /**
   * Archive player events for a season
   */
  private async archivePlayerEvents(season: number): Promise<number> {
    const events = await this.playerEventRepo.find({ where: { season } });

    if (events.length === 0) {
      this.logger.warn(
        `[SeasonArchive] No player events found for Season ${season}`,
      );
      return 0;
    }

    const archivedRecords = events.map((e) =>
      this.archivedPlayerEventRepo.create({
        playerId: e.playerId,
        season: e.season,
        date: e.date,
        eventType: e.eventType,
        icon: e.icon,
        titleKey: e.titleKey,
        matchId: e.matchId,
        titleData: e.titleData,
        details: e.details,
        archivedAt: new Date(),
      }),
    );

    await insertChunked(this.archivedPlayerEventRepo, archivedRecords);
    this.logger.info(
      `[SeasonArchive] Archived ${archivedRecords.length} player events`,
    );
    return archivedRecords.length;
  }
}

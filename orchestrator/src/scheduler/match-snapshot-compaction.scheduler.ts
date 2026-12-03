import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Cron } from '@nestjs/schedule';
import { DataSource, EntityManager } from 'typeorm';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import {
  buildSnapshotBundle,
  SNAPSHOT_EVENT_TYPE_NAME,
  SnapshotSourceRow,
} from '@goalxi/database';
import { CronLocked } from '../common/cron-lock/cron-lock.decorator';
import { CronLockService } from '../common/cron-lock/cron-lock.service';

/** Matches compacted per run. ~26 rows each; the backlog drains over a few runs. */
export const SNAPSHOT_COMPACTION_BATCH_SIZE = 200;
/**
 * How long after completion a match becomes eligible. Settlement and the
 * live reveal ticks are long done by then; the margin just keeps us well
 * away from anything still in flight.
 */
export const SNAPSHOT_COMPACTION_GRACE_MINUTES = 120;

/**
 * Folds the per-row SNAPSHOT events of finished matches into a single
 * `match_snapshot_bundle` row (see `match-snapshot-bundle.ts` in
 * @goalxi/database and migration 1789780000000 for the why).
 *
 * Eligible: `status = completed`, finished more than the grace period ago,
 * and settled (senior) — youth fixtures never get `settled_at`, so they
 * only need the grace period. Each match is compacted in its own
 * transaction: insert/replace the bundle, then delete exactly the rows that
 * went into it. A failure leaves that match untouched for the next run.
 */
@Injectable()
export class MatchSnapshotCompactionSchedulerService {
  @Inject(CronLockService)
  private readonly cronLock!: CronLockService;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  @Cron('0 */10 * * * *')
  @CronLocked('maintenance.match-snapshot.compaction', { ttlMs: 10 * 60_000 })
  async compactFinishedMatches(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(
      now.getTime() - SNAPSHOT_COMPACTION_GRACE_MINUTES * 60_000,
    );

    // Driven by the partial index `idx_match_event_snapshot_pending`, which
    // only holds not-yet-compacted snapshot rows.
    const candidates: { matchId: string }[] = await this.dataSource.query(
      `SELECT m.id AS "matchId"
         FROM "match" m
        WHERE m.id IN (
                SELECT DISTINCT e.match_id
                  FROM match_event e
                 WHERE e.type_name = $1
              )
          AND m.status = 'completed'
          AND COALESCE(m.completed_at, m.scheduled_at) < $2
          AND (m.settled_at IS NOT NULL OR m.is_youth = true)
        LIMIT $3`,
      [SNAPSHOT_EVENT_TYPE_NAME, cutoff, SNAPSHOT_COMPACTION_BATCH_SIZE],
    );

    let compacted = 0;
    let rows = 0;
    for (const { matchId } of candidates) {
      try {
        const n = await this.dataSource.transaction((manager) =>
          this.compactMatch(manager, matchId),
        );
        if (n > 0) {
          compacted++;
          rows += n;
        }
      } catch (error) {
        this.logger.error(
          `[SnapshotCompaction] Failed to compact match ${matchId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }

    if (compacted > 0) {
      this.logger.info(
        `[SnapshotCompaction] Compacted ${rows} snapshot rows from ${compacted} match(es)`,
      );
    }
    return compacted;
  }

  /** Returns the number of snapshot rows folded into the bundle. */
  async compactMatch(manager: EntityManager, matchId: string): Promise<number> {
    // Same order the API read path returns (`phase, minute, second`), with
    // `ctid` making the frequent ties deterministic — it reproduces the
    // insertion (= engine emission) order the read path yields today.
    // Non-snapshot rows are only ordering anchors, so their payloads are
    // not fetched. FOR UPDATE keeps a concurrent writer out until commit.
    const ordered: SnapshotSourceRow[] = await manager.query(
      `SELECT id,
              type_name AS "typeName",
              minute,
              second,
              clock_seconds AS "clockSeconds",
              phase,
              lane,
              "isHome",
              team_id AS "teamId",
              player_id AS "playerId",
              related_player_id AS "relatedPlayerId",
              CASE WHEN type_name = $2 THEN data END AS data,
              CASE WHEN type_name = $2 THEN specialty_contributions END
                AS "specialtyContributions",
              event_class_id AS "eventClassId",
              outcome_id AS "outcomeId",
              outcome_code AS "outcomeCode",
              to_char(event_scheduled_time, 'YYYY-MM-DD"T"HH24:MI:SS.MS')
                AS "eventScheduledTime",
              is_revealed AS "isRevealed",
              to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS') AS "createdAt"
         FROM match_event
        WHERE match_id = $1
        ORDER BY phase, minute, second, ctid
        FOR UPDATE`,
      [matchId, SNAPSHOT_EVENT_TYPE_NAME],
    );

    const bundle = buildSnapshotBundle(ordered);
    if (bundle.items.length === 0) return 0;

    // A bundle can already exist only if the match was re-simulated after
    // an earlier compaction; the fresh rows win.
    await manager.query(
      `INSERT INTO match_snapshot_bundle (match_id, snapshots, snapshot_count)
       VALUES ($1, $2::jsonb, $3)
       ON CONFLICT (match_id) DO UPDATE
         SET snapshots = EXCLUDED.snapshots,
             snapshot_count = EXCLUDED.snapshot_count,
             created_at = now()`,
      [matchId, JSON.stringify(bundle), bundle.items.length],
    );

    await manager.query(
      `DELETE FROM match_event
        WHERE match_id = $1
          AND type_name = $2
          AND id = ANY($3::bigint[])`,
      [matchId, SNAPSHOT_EVENT_TYPE_NAME, bundle.items.map((i) => i.id)],
    );

    return bundle.items.length;
  }
}

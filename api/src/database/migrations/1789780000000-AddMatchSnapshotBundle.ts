import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Post-match snapshot compaction (storage optimisation).
 *
 * SNAPSHOT events are ~50% of `match_event` rows and ~55% of its bytes.
 * Each is ~1 KB, below the TOAST threshold, so it is stored uncompressed
 * and pays a tuple header + 3–4 index entries. After settlement the
 * orchestrator (`MatchSnapshotCompactionSchedulerService`) folds a match's
 * ~26 snapshot rows into ONE row here and deletes the originals; the API
 * expands it back on read (`expandSnapshotBundle` in @goalxi/database).
 *
 * 1. `match_snapshot_bundle` — one row per compacted match. The JSONB is
 *    ~25 KB, so TOAST compresses it (lz4 when the server supports it).
 *    `ON DELETE CASCADE` keeps it in step with the match row.
 * 2. `idx_match_event_snapshot_pending` — partial index over the snapshot
 *    rows that have NOT been compacted yet. It lets the compactor find
 *    candidates without probing every historical match, and it stays tiny
 *    because compacted matches drop out of it.
 *
 * `transaction = false` so the index can be built CONCURRENTLY on a live
 * table (same pattern as 1730500000000-AddMatchEventPendingRevealIndex).
 * Every statement is idempotent so a partial run can simply be re-run.
 */
export class AddMatchSnapshotBundle1789780000000 implements MigrationInterface {
  name = 'AddMatchSnapshotBundle1789780000000';

  public transaction = false;

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "match_snapshot_bundle" (
        "match_id" uuid NOT NULL,
        "snapshots" jsonb NOT NULL,
        "snapshot_count" smallint NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_match_snapshot_bundle" PRIMARY KEY ("match_id"),
        CONSTRAINT "FK_match_snapshot_bundle_match" FOREIGN KEY ("match_id")
          REFERENCES "match"("id") ON DELETE CASCADE
      )
    `);

    // lz4 is faster than the default pglz at a similar ratio. It needs
    // PG14+ built with lz4; fall back silently to pglz otherwise.
    await queryRunner.query(`
      DO $$
      BEGIN
        ALTER TABLE "match_snapshot_bundle"
          ALTER COLUMN "snapshots" SET COMPRESSION lz4;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'lz4 compression unavailable, keeping default: %', SQLERRM;
      END
      $$
    `);

    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_match_event_snapshot_pending"
      ON "match_event" ("match_id")
      WHERE "type_name" = 'snapshot'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Restore compacted snapshots as rows before dropping the bundle table,
    // otherwise rolling back would lose every compacted match's snapshots.
    await queryRunner.query(`
      INSERT INTO "match_event" (
        "id", "match_id", "minute", "second", "clock_seconds", "type_name",
        "team_id", "player_id", "related_player_id", "phase", "lane", "isHome",
        "data", "specialty_contributions", "event_class_id", "outcome_id",
        "outcome_code", "event_scheduled_time", "is_revealed", "created_at"
      )
      SELECT (i->>'id')::uuid, b.match_id, (i->>'minute')::int,
             COALESCE((i->>'second')::int, 0), (i->>'clockSeconds')::int,
             'snapshot', (i->>'teamId')::uuid, (i->>'playerId')::int,
             (i->>'relatedPlayerId')::int, COALESCE(i->>'phase', 'FIRST_HALF'),
             i->>'lane', (i->>'isHome')::boolean, i->'data',
             i->'specialtyContributions', COALESCE((i->>'eventClassId')::smallint, 17),
             (i->>'outcomeId')::smallint, i->>'outcomeCode',
             (i->>'eventScheduledTime')::timestamp,
             COALESCE((i->>'isRevealed')::boolean, true),
             COALESCE((i->>'createdAt')::timestamp, now())
        FROM "match_snapshot_bundle" b
        CROSS JOIN LATERAL jsonb_array_elements(b.snapshots->'items') AS i
      ON CONFLICT ("id") DO NOTHING
    `);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_match_event_snapshot_pending"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "match_snapshot_bundle"`);
  }
}

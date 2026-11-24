import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 2026-11-24 — per-player, per-match average rating, written once by the
 * simulator at settlement (engine `avgStars`: mean of the snapshot power
 * rating `sr`, 0-20+). The match log reads it directly; nothing is
 * recomputed on request.
 *
 * up() also backfills every already-completed match from its SNAPSHOT
 * events so old matches show a rating too.
 */
export class CreatePlayerMatchRating1789760000000 implements MigrationInterface {
  name = 'CreatePlayerMatchRating1789760000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "player_match_rating" (
        "match_id" uuid NOT NULL,
        "player_id" integer NOT NULL,
        "rating" real NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_player_match_rating" PRIMARY KEY ("match_id", "player_id"),
        CONSTRAINT "FK_player_match_rating_match" FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_player_match_rating_player" ON "player_match_rating" ("player_id")`,
    );

    // Backfill completed matches from their snapshots.
    await queryRunner.query(`
      INSERT INTO "player_match_rating" ("match_id", "player_id", "rating")
      SELECT e.match_id,
             (p.value->>'id')::int,
             ROUND(AVG((p.value->>'sr')::numeric), 2)
        FROM match_event e
        JOIN "match" m ON m.id = e.match_id AND m.status = 'completed'
        CROSS JOIN LATERAL jsonb_array_elements(
          COALESCE(e.data->'h'->'ps', '[]'::jsonb) ||
          COALESCE(e.data->'a'->'ps', '[]'::jsonb)
        ) AS p(value)
       WHERE UPPER(e.type_name) = 'SNAPSHOT'
         AND p.value ? 'sr'
         AND p.value ? 'id'
       GROUP BY e.match_id, (p.value->>'id')::int
      ON CONFLICT DO NOTHING
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "player_match_rating"`);
  }
}

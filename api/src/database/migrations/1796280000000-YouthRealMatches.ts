import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Enable real MatchEngine + live broadcast + tactics for youth academy matches:
 *  1. Drop the `match_event.player_id` and `match_event.related_player_id`
 *     foreign keys referencing `player(id)` so youth matches can store
 *     `youth_player.id` (and negative synthetic sparring IDs) without FK errors.
 *     Indexes remain intact and `match.is_youth` discriminates the owning table.
 *  2. Add nullable `match_id` column + FK to `youth_fixture_request` so an
 *     accepted invite or matched pool entry points directly at its scheduled
 *     `match` row.
 */
export class YouthRealMatches1796280000000 implements MigrationInterface {
  name = 'YouthRealMatches1796280000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop any FK on match_event referencing player(id) regardless of auto-generated name.
    await queryRunner.query(`
      DO $$
      DECLARE
        r RECORD;
      BEGIN
        FOR r IN
          SELECT conname
          FROM pg_constraint
          WHERE conrelid = 'match_event'::regclass
            AND confrelid = 'player'::regclass
            AND contype = 'f'
        LOOP
          EXECUTE format('ALTER TABLE "match_event" DROP CONSTRAINT IF EXISTS %I', r.conname);
        END LOOP;
      END $$;
    `);

    await queryRunner.query(`
      ALTER TABLE "youth_fixture_request"
        ADD COLUMN IF NOT EXISTS "match_id" integer
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'FK_youth_fixture_request_match'
            AND conrelid = 'youth_fixture_request'::regclass
        ) THEN
          ALTER TABLE "youth_fixture_request"
            ADD CONSTRAINT "FK_youth_fixture_request_match"
            FOREIGN KEY ("match_id") REFERENCES "match"("id") ON DELETE SET NULL;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "youth_fixture_request"
        DROP CONSTRAINT IF EXISTS "FK_youth_fixture_request_match"
    `);
    await queryRunner.query(`
      ALTER TABLE "youth_fixture_request"
        DROP COLUMN IF EXISTS "match_id"
    `);
  }
}

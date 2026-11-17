import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M0 — `match.league_id` becomes nullable.
 *
 * A youth match has no league: it is the weekly academy fixture between two
 * academies (or an academy and a sparring side). The column was created
 * `NOT NULL` with an FK to `league` (1700000000001-InitialSchema), so the
 * constraint has to go before M1 can insert a youth fixture.
 *
 * The FK itself is left alone: `ON DELETE` behaviour for a NULL value is
 * irrelevant, and dropping/recreating the FK would take an ACCESS EXCLUSIVE
 * lock on the whole `match` table for no gain.
 *
 * down(): rows with a NULL league can only be youth matches (nothing else
 * inserts them), so they are deleted before `SET NOT NULL` — otherwise the
 * revert fails on any world that has played a youth fixture. `is_youth` is
 * not referenced here because migration T5 drops that column before this
 * down() runs during a revert.
 */
export class MakeMatchLeagueNullable1789530000000 implements MigrationInterface {
  name = 'MakeMatchLeagueNullable1789530000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "match" ALTER COLUMN "league_id" DROP NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "match" WHERE "league_id" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "match" ALTER COLUMN "league_id" SET NOT NULL
    `);
  }
}

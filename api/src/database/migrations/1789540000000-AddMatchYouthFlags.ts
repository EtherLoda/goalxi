import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M0 — youth match flags on `match`.
 *
 * `is_youth` exists so that every senior query can exclude youth rows with
 * one predicate (`is_youth = false`). That is the whole point of the column:
 * a youth fixture reuses `type = 'friendly'`, so filtering by `type` alone
 * would leak youth matches into senior friendly lists, competition stats and
 * fixture calendars. M0-8 adds a guard spec that fails when a match query
 * filters on neither `leagueId` nor `is_youth`.
 *
 * `youth_kind` splits the two intake paths: `academy` (a booked match
 * between two real academies, counts towards the record) and `sparring`
 * (the system-provided陪练 opponent, worth less exposure, never counted).
 *
 * No `MatchType` enum change: `match.type` is `varchar(30)` and nothing
 * narrows it in Postgres, so adding a TS enum member is a code-only change.
 */
export class AddMatchYouthFlags1789540000000 implements MigrationInterface {
  name = 'AddMatchYouthFlags1789540000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "match"
        ADD COLUMN "is_youth" boolean NOT NULL DEFAULT false,
        ADD COLUMN "youth_kind" character varying(16)
    `);

    await queryRunner.query(`
      ALTER TABLE "match"
        ADD CONSTRAINT "CHK_match_youth_kind"
        CHECK (
          ("is_youth" = false AND "youth_kind" IS NULL)
          OR ("is_youth" = true AND "youth_kind" IN ('academy', 'sparring'))
        )
    `);

    // The weekly youth tick and the academy fixture list both scan
    // (season, week) within the youth slice.
    await queryRunner.query(`
      CREATE INDEX "IDX_match_is_youth_season_week"
        ON "match" ("is_youth", "season", "week")
    `);

    // Every existing row is a senior match; the DEFAULT already stamped
    // them, this is only here to make the intent explicit for the next
    // reader.
    await queryRunner.query(
      `UPDATE "match" SET "is_youth" = false WHERE "is_youth" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_match_is_youth_season_week"`);
    await queryRunner.query(`
      ALTER TABLE "match" DROP CONSTRAINT "CHK_match_youth_kind"
    `);
    await queryRunner.query(`
      ALTER TABLE "match"
        DROP COLUMN "youth_kind",
        DROP COLUMN "is_youth"
    `);
  }
}

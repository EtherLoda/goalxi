import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M1 — `youth_fixture_request`: the booking table behind the
 * weekly academy match.
 *
 * Why a table and not a column on team_academy: a request is scoped to
 * (season, week) and has its own lifecycle (open -> accepted/declined ->
 * matched). Storing it on the academy row would overwrite last week's
 * history and make "who did I play and why" unanswerable.
 *
 * The unique index on (season, week, from_team_id) is the product rule
 * "one academy fixture per week" enforced in the database: two clicks on
 * the invite button cannot create two fixtures, and a manager cannot join
 * the pool AND invite a friend in the same week.
 */
export class AddYouthFixtureRequest1789560000000 implements MigrationInterface {
  name = 'AddYouthFixtureRequest1789560000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "youth_fixture_request" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "season" integer NOT NULL,
        "week" integer NOT NULL,
        "from_team_id" uuid NOT NULL,
        "to_team_id" uuid,
        "kind" varchar(16) NOT NULL DEFAULT 'pool',
        "status" varchar(16) NOT NULL DEFAULT 'open',
        CONSTRAINT "PK_youth_fixture_request_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_youth_fixture_request_kind"
          CHECK ("kind" IN ('invite', 'pool')),
        CONSTRAINT "CHK_youth_fixture_request_status"
          CHECK ("status" IN ('open', 'accepted', 'declined', 'matched')),
        CONSTRAINT "CHK_youth_fixture_request_target"
          CHECK (
            ("kind" = 'pool' AND "to_team_id" IS NULL)
            OR ("kind" = 'invite' AND "to_team_id" IS NOT NULL)
          ),
        CONSTRAINT "FK_youth_fixture_request_from_team_id"
          FOREIGN KEY ("from_team_id") REFERENCES "team"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_youth_fixture_request_to_team_id"
          FOREIGN KEY ("to_team_id") REFERENCES "team"("id")
          ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_youth_fixture_request_team_week"
        ON "youth_fixture_request" ("season", "week", "from_team_id")
    `);

    // The Thursday tick scans one week at a time.
    await queryRunner.query(`
      CREATE INDEX "IDX_youth_fixture_request_week"
        ON "youth_fixture_request" ("season", "week", "status")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "youth_fixture_request"`);
  }
}

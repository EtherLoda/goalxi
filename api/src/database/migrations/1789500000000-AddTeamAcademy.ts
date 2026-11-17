import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M0 — `team_academy`: the academy as a property of a senior club.
 *
 * Design decision D2: **only manager-owned clubs get an academy.** BOT clubs
 * never train youth, never receive offers, and are never a youth opponent's
 * parent club, so the backfill below is gated on `team.user_id IS NOT NULL`.
 * Creating rows for all ~950 BOT clubs would also make the weekly youth tick
 * walk an order of magnitude more rows for nothing.
 *
 * `founded_week` is `NOT NULL DEFAULT 0` so the backfill can be a single
 * INSERT ... SELECT; 0 means "existed before the academy UI shipped", which
 * the UI renders as "legacy academy" rather than a bogus real week.
 *
 * `rating` / `capacity` / `facility_level` start at 1 / 16 / 1 — the
 * cheapest tier. Existing managers are not gifted a better academy than a
 * new manager would get.
 */
export class AddTeamAcademy1789500000000 implements MigrationInterface {
  name = 'AddTeamAcademy1789500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "team_academy" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "team_id" uuid NOT NULL,
        "rating" integer NOT NULL DEFAULT 1,
        "capacity" integer NOT NULL DEFAULT 16,
        "facility_level" integer NOT NULL DEFAULT 1,
        "coach_staff_id" uuid,
        "founded_week" integer NOT NULL DEFAULT 0,
        "season_intake_bonus" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_team_academy_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_team_academy_rating" CHECK ("rating" BETWEEN 1 AND 5),
        CONSTRAINT "CHK_team_academy_facility_level"
          CHECK ("facility_level" BETWEEN 1 AND 5),
        CONSTRAINT "CHK_team_academy_capacity"
          CHECK ("capacity" BETWEEN 1 AND 40),
        CONSTRAINT "FK_team_academy_team_id"
          FOREIGN KEY ("team_id") REFERENCES "team"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_team_academy_coach_staff_id"
          FOREIGN KEY ("coach_staff_id") REFERENCES "staff"("id")
          ON DELETE SET NULL
      )
    `);

    // One academy per club, enforced by the DB rather than by service code.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_team_academy_team_id" ON "team_academy" ("team_id")`,
    );

    // Backfill: manager-owned clubs only (D2).
    await queryRunner.query(`
      INSERT INTO "team_academy"
        ("team_id", "rating", "capacity", "facility_level", "founded_week")
      SELECT t."id", 1, 16, 1, 0
        FROM "team" t
       WHERE t."user_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The unique index goes with the table.
    await queryRunner.query(`DROP TABLE "team_academy"`);
  }
}

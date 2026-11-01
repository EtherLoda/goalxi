import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When the current manager took charge of a team.
 *
 * ## Why a column and not "read the user's row"
 *
 * The league feed needs to say *when* a manager arrived, and the only trace of
 * a manager today is `team.user_id` — the current owner, with no timestamp.
 * `user.created_at` is close (registration enqueues the claim job immediately)
 * but it stops being true the moment a team changes hands, and onboarding
 * re-uses the BOT row rather than inserting a new one.
 *
 * ## Backfill
 *
 * For the rows that already have an owner, `user.created_at` is the closest
 * honest approximation: register → `assign-team` job → claim happens within
 * seconds. Rows without an owner stay NULL — a BOT has no manager and the feed
 * must not invent one.
 *
 * ## Idempotency
 *
 * `ADD COLUMN IF NOT EXISTS` plus a `WHERE manager_since IS NULL` backfill, so
 * a re-run cannot double-stamp or overwrite a real value.
 */
export class AddTeamManagerSince1788000000120 implements MigrationInterface {
  name = 'AddTeamManagerSince1788000000120';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "team" ADD COLUMN IF NOT EXISTS "manager_since" TIMESTAMPTZ NULL`,
    );

    await queryRunner.query(`
      UPDATE "team" t
      SET "manager_since" = u."created_at"
      FROM "user" u
      WHERE t."user_id" = u."id"
        AND t."manager_since" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "team" DROP COLUMN IF EXISTS "manager_since"`,
    );
  }
}

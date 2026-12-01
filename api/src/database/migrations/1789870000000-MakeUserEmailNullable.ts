import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Make `user.email` nullable so new managers can register with just
 * `username` + `password` and leave `email` blank (optional, unverified).
 *
 * The partial unique index is tightened to ignore NULLs explicitly
 * (`WHERE "deleted_at" IS NULL AND "email" IS NOT NULL`) so multiple
 * users without an email address never collide, while any non-null email
 * remains unique among active users.
 */
export class MakeUserEmailNullable1789870000000 implements MigrationInterface {
  name = 'MakeUserEmailNullable1789870000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user"
      ALTER COLUMN "email" DROP NOT NULL
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_user_email"
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_user_email" ON "user" ("email")
      WHERE "deleted_at" IS NULL AND "email" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_user_email"
    `);
    await queryRunner.query(`
      UPDATE "user"
      SET "email" = COALESCE("username", "id"::text) || '@placeholder.local'
      WHERE "email" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "user"
      ALTER COLUMN "email" SET NOT NULL
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_user_email" ON "user" ("email")
      WHERE "deleted_at" IS NULL
    `);
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds `squad_sort` to `user` so a manager's chosen sort order on the senior
 * squad page (e.g. `shirtNumber:asc`, `overall:desc`, `skill:pace:desc`) is
 * persisted on their account and restored automatically on subsequent logins.
 */
export class AddUserSquadSort1789930000000 implements MigrationInterface {
  name = 'AddUserSquadSort1789930000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user"
      ADD COLUMN IF NOT EXISTS "squad_sort" varchar(64) DEFAULT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user" DROP COLUMN IF EXISTS "squad_sort"`,
    );
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the three hireable-but-inert staff roles used by the staff page.
 *
 * `tactical_assistant`, `finance_director` and `psychology_expert` have no
 * gameplay effect yet. They are separate from the existing
 * `psychology_coach` role, which still owns mental-skill training.
 */
export class AddStaffManagementRoles1789300000000
  implements MigrationInterface
{
  name = 'AddStaffManagementRoles1789300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE "staff_role_enum_new" AS ENUM (
        'fitness_coach',
        'strength_coach',
        'psychology_coach',
        'technical_coach',
        'set_piece_coach',
        'goalkeeper_coach',
        'team_doctor',
        'tactical_assistant',
        'finance_director',
        'psychology_expert'
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "staff"
      ALTER COLUMN "role" TYPE "staff_role_enum_new"
      USING "role"::text::"staff_role_enum_new"
    `);
    await queryRunner.query(`DROP TYPE "staff_role_enum"`);
    await queryRunner.query(
      `ALTER TYPE "staff_role_enum_new" RENAME TO "staff_role_enum"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // These roles are new in this migration and have no production data
    // worth preserving. Delete any rows created while they existed so the
    // old enum can be restored without a cast failure.
    await queryRunner.query(`
      DELETE FROM "coach_player_assignment"
      WHERE "coach_id" IN (
        SELECT "id" FROM "staff"
        WHERE "role" IN (
          'tactical_assistant',
          'finance_director',
          'psychology_expert'
        )
      )
    `);
    await queryRunner.query(`
      DELETE FROM "staff"
      WHERE "role" IN (
        'tactical_assistant',
        'finance_director',
        'psychology_expert'
      )
    `);

    await queryRunner.query(`
      CREATE TYPE "staff_role_enum_old" AS ENUM (
        'fitness_coach',
        'strength_coach',
        'psychology_coach',
        'technical_coach',
        'set_piece_coach',
        'goalkeeper_coach',
        'team_doctor'
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "staff"
      ALTER COLUMN "role" TYPE "staff_role_enum_old"
      USING "role"::text::"staff_role_enum_old"
    `);
    await queryRunner.query(`DROP TYPE "staff_role_enum"`);
    await queryRunner.query(
      `ALTER TYPE "staff_role_enum_old" RENAME TO "staff_role_enum"`,
    );
  }
}

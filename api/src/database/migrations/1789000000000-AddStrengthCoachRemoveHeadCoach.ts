import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Replace `HEAD_COACH` with `STRENGTH_COACH` in `staff_role_enum`.
 *
 * The head-coach role is removed from the game. The new strength
 * coach trains pace + strength only; the fitness coach is
 * stamina-only and is not assignable to players.
 *
 * Postgres 16 has no `ALTER TYPE ... DROP VALUE`, so this uses the
 * same 4-step type-swap pattern as
 * `1724000000000-RemoveYouthCoachRole.ts`.
 *
 * Data handling:
 *   - Assignments belonging to head / fitness / doctor coaches are
 *     deleted first. Fitness and doctor remain hireable, but they are
 *     no longer valid training assignees.
 *   - Head-coach rows are deleted. The role no longer exists in code,
 *     so keeping them would leave undecodable enum values.
 *
 * `down()` maps existing `strength_coach` rows to `fitness_coach`
 * before restoring the old enum. It does not recreate deleted head
 * coaches; that data cannot be recovered automatically.
 */
export class AddStrengthCoachRemoveHeadCoach1789000000000
  implements MigrationInterface
{
  name = 'AddStrengthCoachRemoveHeadCoach1789000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Step 0: drop assignments for roles that can no longer be
    // assigned, including every head-coach assignment.
    await queryRunner.query(`
      DELETE FROM "coach_player_assignment"
       WHERE "coach_id" IN (
         SELECT "id" FROM "staff"
          WHERE "role" IN ('head_coach', 'fitness_coach', 'team_doctor')
       )
    `);

    // Step 0b: remove head-coach rows so the enum swap cannot hit an
    // undecodable value.
    await queryRunner.query(`
      DELETE FROM "staff" WHERE "role" = 'head_coach'
    `);

    // Step 0c: enforce one coach per player. Keep one surviving row
    // per player before adding the unique constraint (legacy data
    // could have up to five assignments per player).
    await queryRunner.query(`
      DELETE FROM "coach_player_assignment" a
       USING "coach_player_assignment" b
       WHERE a."player_id" = b."player_id"
         AND a."ctid" > b."ctid"
    `);

    await queryRunner.query(`
      ALTER TABLE "coach_player_assignment"
        ADD CONSTRAINT "UQ_coach_player_assignment_player"
        UNIQUE ("player_id")
    `);

    // Step 1: create the new enum with strength_coach and without
    // head_coach.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'staff_role_enum_new') THEN
          CREATE TYPE "public"."staff_role_enum_new" AS ENUM (
            'fitness_coach',
            'strength_coach',
            'psychology_coach',
            'technical_coach',
            'set_piece_coach',
            'goalkeeper_coach',
            'team_doctor'
          );
        END IF;
      END
      $$;
    `);

    // Step 2: swap the column over.
    await queryRunner.query(`
      ALTER TABLE "staff"
        ALTER COLUMN "role" TYPE "public"."staff_role_enum_new"
        USING "role"::text::"public"."staff_role_enum_new"
    `);

    // Step 3: drop the old enum type.
    await queryRunner.query(`
      DROP TYPE "public"."staff_role_enum"
    `);

    // Step 4: rename the new type back to the canonical name.
    await queryRunner.query(`
      ALTER TYPE "public"."staff_role_enum_new" RENAME TO "staff_role_enum"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "coach_player_assignment"
        DROP CONSTRAINT "UQ_coach_player_assignment_player"
    `);

    // strength_coach has no equivalent in the old enum; fold it into
    // fitness_coach before the swap.
    await queryRunner.query(`
      UPDATE "staff" SET "role" = 'fitness_coach'
       WHERE "role" = 'strength_coach'
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'staff_role_enum_old') THEN
          CREATE TYPE "public"."staff_role_enum_old" AS ENUM (
            'head_coach',
            'fitness_coach',
            'psychology_coach',
            'technical_coach',
            'set_piece_coach',
            'goalkeeper_coach',
            'team_doctor'
          );
        END IF;
      END
      $$;
    `);

    await queryRunner.query(`
      ALTER TABLE "staff"
        ALTER COLUMN "role" TYPE "public"."staff_role_enum_old"
        USING "role"::text::"public"."staff_role_enum_old"
    `);

    await queryRunner.query(`
      DROP TYPE "public"."staff_role_enum"
    `);

    await queryRunner.query(`
      ALTER TYPE "public"."staff_role_enum_old" RENAME TO "staff_role_enum"
    `);
  }
}

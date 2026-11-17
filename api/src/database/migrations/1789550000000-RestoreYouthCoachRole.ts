import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M0 — restore the `youth_coach` value on `staff_role_enum`.
 *
 * 1724000000000-RemoveYouthCoachRole removed it with the classic "swap the
 * enum type" dance because Postgres 16 could not `DROP VALUE`. Adding a
 * value is the cheap direction: `ALTER TYPE ... ADD VALUE IF NOT EXISTS`
 * works inside a transaction on PG 12+ as long as the new value is not used
 * in the same transaction, which is why this migration only adds the label
 * and touches no rows. The repo pins `postgres:18.6-alpine`.
 *
 * Ordering matters: the TS enum member (`StaffRole.YOUTH_COACH`), the
 * hiring/assignment branches in `staffs.service.ts` and the academy's
 * `coach_staff_id` FK all assume the label exists, so this migration must
 * land with that code, not before it.
 *
 * down(): intentionally a no-op. PG 18 does support `ALTER TYPE ... DROP
 * VALUE`, but it refuses while any row still carries the label, and by the
 * time a revert is requested those rows are live academy coaches. Deleting
 * the label here would either fail or silently corrupt academies, so the
 * revert leaves the label in place (unused labels are harmless) and the
 * comment below records why.
 */
export class RestoreYouthCoachRole1789550000000 implements MigrationInterface {
  name = 'RestoreYouthCoachRole1789550000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TYPE "public"."staff_role_enum" ADD VALUE IF NOT EXISTS 'youth_coach'
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // No-op on purpose — see the class docstring. Removing the label would
    // break any academy that points `team_academy.coach_staff_id` at a
    // youth coach, which is exactly the state this migration exists to
    // create.
  }
}

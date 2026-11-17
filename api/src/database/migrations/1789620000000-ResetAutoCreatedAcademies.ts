import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Founding became explicit on 2026-11-17: opening /academy no longer
 * creates a row, the manager presses a button instead. Rows created by the
 * old auto-create path are empty shells (no youth, no logs, no coach, no
 * hall entries) and would hide the founding call to action, so they are
 * removed. Any academy that ever held a player is left untouched.
 */
export class ResetAutoCreatedAcademies1789620000000 implements MigrationInterface {
  name = 'ResetAutoCreatedAcademies1789620000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      [
        'DELETE FROM "team_academy" ta',
        'WHERE NOT EXISTS (',
        '  SELECT 1 FROM "player" p',
        '  WHERE p."team_id" = ta."team_id" AND p."is_youth" = true',
        ')',
        'AND ta."coach_staff_id" IS NULL',
        'AND NOT EXISTS (',
        '  SELECT 1 FROM "youth_training_log" l WHERE l."team_id" = ta."team_id"',
        ')',
        'AND NOT EXISTS (',
        '  SELECT 1 FROM "academy_hall_of_fame" h WHERE h."team_id" = ta."team_id"',
        ')',
      ].join('\n'),
    );
  }

  /** Irreversible by design: the deleted rows carried no data. */
  public async down(_queryRunner: QueryRunner): Promise<void> {
    return;
  }
}

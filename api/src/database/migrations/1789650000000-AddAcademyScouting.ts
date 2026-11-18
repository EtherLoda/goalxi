import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 2026-11-18 — replace the auto-intake + draw budget with a hired scout.
 *
 * Before this migration the academy generated 3-5 candidates for free every
 * week and the manager could spend 3 extra draws on top. The rework makes
 * scouting a staffing decision: `staff_role_enum` gains `youth_scout`, the
 * academy points at that staff row, and the scout's level (1-3) becomes the
 * weekly call budget. One recruit per week, and a recruit closes the week.
 *
 * The three old counters (`intake_week`, `draw_week`, `draws_this_week`) are
 * dropped rather than repurposed: an intake no longer exists, so keeping the
 * columns would only invite a second, shadowing source of truth.
 *
 * Ordering note: `ALTER TYPE ... ADD VALUE` is the first statement. On
 * PG 12+ it may run inside the migration transaction, but the new value
 * cannot be used until that transaction commits — which is why nothing here
 * writes a `youth_scout` row.
 */
export class AddAcademyScouting1789650000000 implements MigrationInterface {
  name = 'AddAcademyScouting1789650000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const statements = [
      "ALTER TYPE \"public\".\"staff_role_enum\" ADD VALUE IF NOT EXISTS 'youth_scout'",
      "ALTER TABLE \"team_academy\" ADD \"scout_staff_id\" uuid",
      "ALTER TABLE \"team_academy\" ADD CONSTRAINT \"FK_team_academy_scout_staff\" FOREIGN KEY (\"scout_staff_id\") REFERENCES \"staff\"(\"id\") ON DELETE SET NULL",
      "ALTER TABLE \"team_academy\" ADD \"scout_call_week\" integer NOT NULL DEFAULT 0",
      "ALTER TABLE \"team_academy\" ADD \"scout_calls_used\" integer NOT NULL DEFAULT 0",
      "ALTER TABLE \"team_academy\" ADD \"recruit_week\" integer NOT NULL DEFAULT 0",
      "ALTER TABLE \"team_academy\" DROP COLUMN \"intake_week\"",
      "ALTER TABLE \"team_academy\" DROP COLUMN \"draw_week\"",
      "ALTER TABLE \"team_academy\" DROP COLUMN \"draws_this_week\"",
    ];
    for (const statement of statements) {
      await queryRunner.query(statement);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const statements = [
      "ALTER TABLE \"team_academy\" ADD \"intake_week\" integer NOT NULL DEFAULT 0",
      "ALTER TABLE \"team_academy\" ADD \"draw_week\" integer NOT NULL DEFAULT 0",
      "ALTER TABLE \"team_academy\" ADD \"draws_this_week\" integer NOT NULL DEFAULT 0",
      "ALTER TABLE \"team_academy\" DROP CONSTRAINT \"FK_team_academy_scout_staff\"",
      "ALTER TABLE \"team_academy\" DROP COLUMN \"scout_staff_id\"",
      "ALTER TABLE \"team_academy\" DROP COLUMN \"scout_call_week\"",
      "ALTER TABLE \"team_academy\" DROP COLUMN \"scout_calls_used\"",
      "ALTER TABLE \"team_academy\" DROP COLUMN \"recruit_week\"",
    ];
    for (const statement of statements) {
      await queryRunner.query(statement);
    }
    // The enum value is intentionally left behind: PG 18 can drop it, but
    // every older install cannot, and a leftover value is harmless because
    // nothing references it once the columns are gone.
  }
}

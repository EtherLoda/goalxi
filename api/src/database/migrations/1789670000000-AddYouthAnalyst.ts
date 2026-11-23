import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * D23 (2026-11-23) — the academy analyst.
 *
 * `staff_role_enum` gains `youth_analyst` and `team_academy` points at the
 * analyst's staff row. Same shape as 1789650000000-AddAcademyScouting:
 * `ALTER TYPE ... ADD VALUE` runs first and nothing in this migration writes
 * a `youth_analyst` row, because the new label cannot be used until the
 * migration transaction commits.
 *
 * No data backfill: existing academies start without an analyst, so their
 * weekly observation budget drops from the old fixed 3 to the base 1
 * (decision N14 — announce, do not gift an analyst).
 */
export class AddYouthAnalyst1789670000000 implements MigrationInterface {
  name = 'AddYouthAnalyst1789670000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const statements = [
      "ALTER TYPE \"public\".\"staff_role_enum\" ADD VALUE IF NOT EXISTS 'youth_analyst'",
      "ALTER TABLE \"team_academy\" ADD \"analyst_staff_id\" uuid",
      "ALTER TABLE \"team_academy\" ADD CONSTRAINT \"FK_team_academy_analyst_staff\" FOREIGN KEY (\"analyst_staff_id\") REFERENCES \"staff\"(\"id\") ON DELETE SET NULL",
      // This week's cap, frozen with the week (see TeamAcademyEntity.obsMax).
      "ALTER TABLE \"team_academy\" ADD \"obs_max\" integer NOT NULL DEFAULT 1",
    ];
    for (const statement of statements) {
      await queryRunner.query(statement);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "ALTER TABLE \"team_academy\" DROP CONSTRAINT \"FK_team_academy_analyst_staff\"",
    );
    await queryRunner.query("ALTER TABLE \"team_academy\" DROP COLUMN \"obs_max\"");
    await queryRunner.query("ALTER TABLE \"team_academy\" DROP COLUMN \"analyst_staff_id\"");
    // The enum label stays: see 1789550000000 / 1789650000000 for why
    // dropping a label on revert is unsafe and a leftover one is harmless.
  }
}

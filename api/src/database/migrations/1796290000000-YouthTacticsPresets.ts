import { MigrationInterface, QueryRunner } from 'typeorm';

export class YouthTacticsPresets1796290000000 implements MigrationInterface {
  name = 'YouthTacticsPresets1796290000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "tactics_preset" ADD COLUMN IF NOT EXISTS "is_youth" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tactics_preset_team_youth_default" ON "tactics_preset" ("team_id", "is_youth", "is_default")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_tactics_preset_team_youth_default"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tactics_preset" DROP COLUMN IF EXISTS "is_youth"`,
    );
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFanSeasonExpectation1789820000000 implements MigrationInterface {
  name = 'AddFanSeasonExpectation1789820000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fan" ADD COLUMN IF NOT EXISTS "season_expectation" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "fan" ADD COLUMN IF NOT EXISTS "seasons_in_tier" integer NOT NULL DEFAULT 1`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fan" DROP COLUMN IF EXISTS "seasons_in_tier"`,
    );
    await queryRunner.query(
      `ALTER TABLE "fan" DROP COLUMN IF EXISTS "season_expectation"`,
    );
  }
}

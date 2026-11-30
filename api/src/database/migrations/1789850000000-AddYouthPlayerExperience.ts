import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddYouthPlayerExperience1789850000000 implements MigrationInterface {
  name = 'AddYouthPlayerExperience1789850000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "youth_player" ADD COLUMN IF NOT EXISTS "experience" double precision NOT NULL DEFAULT 0`,
    );

    // Seed existing academy prospects with L1-L2 cumulative XP (10..34)
    await queryRunner.query(`
      UPDATE "youth_player"
      SET "experience" = ROUND((10 + random() * 24)::numeric, 1)::double precision
      WHERE "experience" = 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "youth_player" DROP COLUMN IF EXISTS "experience"`,
    );
  }
}

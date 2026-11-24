import { MigrationInterface, QueryRunner } from 'typeorm';

/** 2026-11-24 — manager-assigned shirt number (1-50), unique per team. */
export class AddPlayerShirtNumber1789750000000 implements MigrationInterface {
  name = 'AddPlayerShirtNumber1789750000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "player" ADD COLUMN IF NOT EXISTS "shirt_number" smallint`);
    await queryRunner.query(`
      ALTER TABLE "player"
        ADD CONSTRAINT "CHK_player_shirt_number"
        CHECK ("shirt_number" IS NULL OR ("shirt_number" BETWEEN 1 AND 50))
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_player_team_shirt_number"
        ON "player" ("team_id", "shirt_number")
        WHERE "shirt_number" IS NOT NULL AND "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_player_team_shirt_number"`);
    await queryRunner.query(`ALTER TABLE "player" DROP CONSTRAINT IF EXISTS "CHK_player_shirt_number"`);
    await queryRunner.query(`ALTER TABLE "player" DROP COLUMN IF EXISTS "shirt_number"`);
  }
}

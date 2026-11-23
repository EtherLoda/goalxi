import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 2026-11-23 — youth injuries (blueprint 4.6, no-fatigue version).
 *
 * Three nullable/defaulted columns on `youth_player`; no backfill, every
 * existing youth starts fit.
 */
export class AddYouthInjury1789680000000 implements MigrationInterface {
  name = 'AddYouthInjury1789680000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "youth_player" ADD "injury_weeks" integer NOT NULL DEFAULT 0');
    await queryRunner.query('ALTER TABLE "youth_player" ADD "injury_state" character varying(16)');
    await queryRunner.query('ALTER TABLE "youth_player" ADD "injury_type" character varying(16)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "youth_player" DROP COLUMN "injury_type"');
    await queryRunner.query('ALTER TABLE "youth_player" DROP COLUMN "injury_state"');
    await queryRunner.query('ALTER TABLE "youth_player" DROP COLUMN "injury_weeks"');
  }
}

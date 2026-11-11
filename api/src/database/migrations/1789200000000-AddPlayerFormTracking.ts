import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tracks the game-week of each player's last form recalculation.
 *
 * Form is no longer recomputed for every player every week. The weekly
 * settlement updates roughly one third of each squad and biases the
 * selection toward players whose form has gone longest without moving,
 * so the selector needs a durable `(season, week)` bookmark.
 */
export class AddPlayerFormTracking1789200000000 implements MigrationInterface {
  name = 'AddPlayerFormTracking1789200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "player"
        ADD COLUMN IF NOT EXISTS "form_last_changed_season" integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "form_last_changed_week" integer NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "player"
        DROP COLUMN IF EXISTS "form_last_changed_week",
        DROP COLUMN IF EXISTS "form_last_changed_season"
    `);
  }
}

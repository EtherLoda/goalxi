import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 2026-11-24 — `position` becomes a manager-owned memo label.
 *
 * Until now the youth generator wrote its slot (DM, RW, ...) into
 * `position` and promotion carried it to the senior row, so some players
 * showed a position and most did not. From now on every player starts
 * with no label and only the manager sets one, so clear every
 * generator-written value. There was no way for a user to set one before
 * this change, so nothing user-entered is lost.
 *
 * Irreversible by nature: down() is a no-op.
 */
export class ClearPlayerPositionLabels1789740000000 implements MigrationInterface {
  name = 'ClearPlayerPositionLabels1789740000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "player" SET "position" = NULL WHERE "position" IS NOT NULL`);
    await queryRunner.query(`UPDATE "youth_player" SET "position" = NULL WHERE "position" IS NOT NULL`);
  }

  public async down(): Promise<void> {
    // Generated slots are not restored.
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds `active_yellow_cards` and `suspended_matches` to `player` to track
 * live disciplinary state:
 *   - Red card -> 1-match suspension (`suspended_matches += 1`)
 *   - 3 accumulated yellow cards -> converts to 1-match suspension and resets
 *     `active_yellow_cards` modulo 3.
 */
export class AddPlayerDisciplineColumns1789940000000
  implements MigrationInterface
{
  name = 'AddPlayerDisciplineColumns1789940000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "player"
      ADD COLUMN IF NOT EXISTS "active_yellow_cards" smallint NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "suspended_matches" smallint NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "player"
      DROP COLUMN IF EXISTS "suspended_matches",
      DROP COLUMN IF EXISTS "active_yellow_cards"
    `);
  }
}

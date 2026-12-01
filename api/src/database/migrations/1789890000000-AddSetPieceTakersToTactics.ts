import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Add optional `free_kick_taker_id` and `penalty_taker_id` columns to
 * `match_tactics` and `tactics_preset`.
 *
 * `NULL` means auto-select the best eligible on-pitch outfield player at
 * execution time (also used as the fallback if a designated taker is
 * substituted off or sent off during the match).
 */
export class AddSetPieceTakersToTactics1789890000000
  implements MigrationInterface
{
  name = 'AddSetPieceTakersToTactics1789890000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "match_tactics"
      ADD COLUMN IF NOT EXISTS "free_kick_taker_id" integer NULL,
      ADD COLUMN IF NOT EXISTS "penalty_taker_id" integer NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "tactics_preset"
      ADD COLUMN IF NOT EXISTS "free_kick_taker_id" integer NULL,
      ADD COLUMN IF NOT EXISTS "penalty_taker_id" integer NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "tactics_preset"
      DROP COLUMN IF EXISTS "penalty_taker_id",
      DROP COLUMN IF EXISTS "free_kick_taker_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "match_tactics"
      DROP COLUMN IF EXISTS "penalty_taker_id",
      DROP COLUMN IF EXISTS "free_kick_taker_id"
    `);
  }
}

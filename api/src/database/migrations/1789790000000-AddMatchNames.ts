import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-match frozen name dictionary (`match_names`).
 *
 * Team names, player names, and starting elevens are frozen at match time
 * and stored once per match here instead of being duplicated across every
 * `match_event.data` JSONB payload. Legacy matches without a `match_names`
 * row keep reading their embedded strings seamlessly.
 */
export class AddMatchNames1789790000000 implements MigrationInterface {
  name = 'AddMatchNames1789790000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "match_names" (
        "match_id" uuid NOT NULL,
        "names" jsonb NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_match_names" PRIMARY KEY ("match_id"),
        CONSTRAINT "FK_match_names_match" FOREIGN KEY ("match_id")
          REFERENCES "match"("id") ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "match_names"`);
  }
}

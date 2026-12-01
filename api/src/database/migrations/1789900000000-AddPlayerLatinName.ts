import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Add optional `latin_name` column to `player` and `youth_player` so
 * non-Latin players (starting with CN) can carry both their native Han name
 * (`name`, e.g. "张伟豪") and their verified Pinyin romanization
 * (`latin_name`, e.g. "Zhang Weihao") for avatars, EN locale display, and
 * Pinyin search.
 *
 * Existing rows keep `latin_name = NULL` and remain backward compatible.
 */
export class AddPlayerLatinName1789900000000 implements MigrationInterface {
  name = 'AddPlayerLatinName1789900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "player"
      ADD COLUMN IF NOT EXISTS "latin_name" varchar(80) NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "youth_player"
      ADD COLUMN IF NOT EXISTS "latin_name" varchar(80) NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_player_latin_name_trgm"
      ON "player" USING GIN (latin_name gin_trgm_ops)
      WHERE latin_name IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "idx_player_latin_name_trgm"`,
    );
    await queryRunner.query(`
      ALTER TABLE "youth_player"
      DROP COLUMN IF EXISTS "latin_name"
    `);
    await queryRunner.query(`
      ALTER TABLE "player"
      DROP COLUMN IF EXISTS "latin_name"
    `);
  }
}

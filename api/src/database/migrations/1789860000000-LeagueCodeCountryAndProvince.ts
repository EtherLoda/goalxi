import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 1. League naming + multi-country reservation:
 *    - Adds `league.country` (`varchar(2) NOT NULL DEFAULT 'CN'`, ISO 3166-1 alpha-2)
 *      with an index on `(country, tier, tierDivision)`.
 *    - Backfills `league.name` to canonical Hattrick-style Roman codes:
 *      `I`, `II.1`..`II.4`, `III.1`..`III.16`, `IV.1`..`IV.64`.
 * 2. Team country & province (replacing city):
 *    - Adds `team.country` (`varchar(2) NOT NULL DEFAULT 'CN'`), backfilled from `nationality`.
 *    - Adds `team.province` (`varchar(64) NULL`).
 *    - Drops `team.city`.
 * 3. Player country:
 *    - Adds `player.country` (`varchar(2) NOT NULL DEFAULT 'CN'`) and
 *      `youth_player.country` (`varchar(2) NOT NULL DEFAULT 'CN'`).
 *      Currently China-only (`'CN'`).
 */
export class LeagueCodeCountryAndProvince1789860000000
  implements MigrationInterface
{
  name = 'LeagueCodeCountryAndProvince1789860000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. League country + canonical Roman naming
    await queryRunner.query(`
      ALTER TABLE "league"
      ADD COLUMN IF NOT EXISTS "country" varchar(2) NOT NULL DEFAULT 'CN'
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_league_country_tier_division"
      ON "league" ("country", "tier", "tierDivision")
    `);
    await queryRunner.query(`
      UPDATE "league"
      SET "name" = CASE "tier"
        WHEN 1 THEN 'I'
        WHEN 2 THEN 'II.' || "tierDivision"::text
        WHEN 3 THEN 'III.' || "tierDivision"::text
        WHEN 4 THEN 'IV.' || "tierDivision"::text
        WHEN 5 THEN 'V.' || "tierDivision"::text
        WHEN 6 THEN 'VI.' || "tierDivision"::text
        ELSE 'L' || "tier"::text || '.' || "tierDivision"::text
      END
    `);

    // 2. Team country + province, drop city
    await queryRunner.query(`
      ALTER TABLE "team"
      ADD COLUMN IF NOT EXISTS "country" varchar(2) NOT NULL DEFAULT 'CN'
    `);
    await queryRunner.query(`
      UPDATE "team"
      SET "country" = COALESCE(NULLIF(UPPER(TRIM("nationality")), ''), 'CN')
    `);
    await queryRunner.query(`
      ALTER TABLE "team"
      ADD COLUMN IF NOT EXISTS "province" varchar(64)
    `);
    await queryRunner.query(`
      ALTER TABLE "team"
      DROP COLUMN IF EXISTS "city"
    `);

    // 3. Player & youth_player country (China-only for now)
    await queryRunner.query(`
      ALTER TABLE "player"
      ADD COLUMN IF NOT EXISTS "country" varchar(2) NOT NULL DEFAULT 'CN'
    `);
    await queryRunner.query(`
      UPDATE "player"
      SET "country" = 'CN',
          "nationality" = 'CN'
      WHERE "country" IS DISTINCT FROM 'CN' OR "nationality" IS DISTINCT FROM 'CN'
    `);
    await queryRunner.query(`
      ALTER TABLE "youth_player"
      ADD COLUMN IF NOT EXISTS "country" varchar(2) NOT NULL DEFAULT 'CN'
    `);
    await queryRunner.query(`
      UPDATE "youth_player"
      SET "country" = 'CN',
          "nationality" = 'CN'
      WHERE "country" IS DISTINCT FROM 'CN' OR "nationality" IS DISTINCT FROM 'CN'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "youth_player"
      DROP COLUMN IF EXISTS "country"
    `);
    await queryRunner.query(`
      ALTER TABLE "player"
      DROP COLUMN IF EXISTS "country"
    `);
    await queryRunner.query(`
      ALTER TABLE "team"
      ADD COLUMN IF NOT EXISTS "city" varchar(64)
    `);
    await queryRunner.query(`
      ALTER TABLE "team"
      DROP COLUMN IF EXISTS "province"
    `);
    await queryRunner.query(`
      ALTER TABLE "team"
      DROP COLUMN IF EXISTS "country"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_league_country_tier_division"
    `);
    await queryRunner.query(`
      ALTER TABLE "league"
      DROP COLUMN IF EXISTS "country"
    `);
  }
}

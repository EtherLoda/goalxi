import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M2: per-skill fog state, the academy-product tag and the first-
 * team debut day.
 *
 * - youth_fog: JSON confidence per skill (training/matches/observation).
 *   Kept on `player` because the fog dies with the youth row and a
 *   separate table would need its own FK + cascade for no gain.
 * - academy_product: set when a youth is promoted (D7). It survives the
 *   promotion forever, which is what the debut news and the club's
 *   academy hall of fame read.
 * - academy_debut_day: game day of the first senior appearance; NULL until
 *   the player actually plays a senior minute.
 *
 * All three are additive and nullable/defaulted, so the down() can drop
 * them without touching any other row.
 */
export class AddYouthFogAndDebutTag1789590000000 implements MigrationInterface {
  name = 'AddYouthFogAndDebutTag1789590000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "player" ADD COLUMN "youth_fog" jsonb NOT NULL DEFAULT \'{}\'::jsonb',
    );
    await queryRunner.query(
      'ALTER TABLE "player" ADD COLUMN "academy_product" boolean NOT NULL DEFAULT false',
    );
    await queryRunner.query(
      'ALTER TABLE "player" ADD COLUMN "academy_debut_day" integer',
    );
    // Weekly attention budget (blueprint 6.1: 3 points per academy, not per
    // player). Lives on the academy so the manager cannot farm attention by
    // filling the roster.
    await queryRunner.query(
      'ALTER TABLE "team_academy" ADD COLUMN "obs_week" integer NOT NULL DEFAULT 0',
    );
    await queryRunner.query(
      'ALTER TABLE "team_academy" ADD COLUMN "obs_points" integer NOT NULL DEFAULT 3',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "team_academy" DROP COLUMN "obs_points"');
    await queryRunner.query('ALTER TABLE "team_academy" DROP COLUMN "obs_week"');
    await queryRunner.query('ALTER TABLE "player" DROP COLUMN "academy_debut_day"');
    await queryRunner.query('ALTER TABLE "player" DROP COLUMN "academy_product"');
    await queryRunner.query('ALTER TABLE "player" DROP COLUMN "youth_fog"');
  }
}

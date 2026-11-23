import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 2026-11-23 — academy rating rework.
 *
 * Old scale: 100..500 points, 100 per star, settled once a season.
 * New scale: 0..600 points with thresholds ★1 0 / ★2 50 / ★3 150 /
 * ★4 300 / ★5 500, settled every week (-3 decay, +5 per youth win, +1 per
 * graduate senior appearance up to 5) and on each promotion.
 *
 * The two scales do not map onto each other, so every academy restarts at
 * ★1 / 0 points / capacity 16 (dev data; agreed to rebuild). New academies
 * also start at ★1 instead of being seeded from the club's ELO.
 */
export class ReworkAcademyRating1789700000000 implements MigrationInterface {
  name = 'ReworkAcademyRating1789700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1789600000000 pinned the old 100..500 scale; widen it to 0..600 first.
    await queryRunner.query('ALTER TABLE "team_academy" DROP CONSTRAINT IF EXISTS "CHK_team_academy_rating_points"');
    await queryRunner.query(
      'ALTER TABLE "team_academy" ADD CONSTRAINT "CHK_team_academy_rating_points" CHECK ("rating_points" BETWEEN 0 AND 600)',
    );
    await queryRunner.query('ALTER TABLE "team_academy" ADD "week_senior_apps" integer NOT NULL DEFAULT 0');
    await queryRunner.query('ALTER TABLE "team_academy" ALTER COLUMN "rating_points" SET DEFAULT 0');
    await queryRunner.query('UPDATE "team_academy" SET "rating_points" = 0, "rating" = 1, "capacity" = 16');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "team_academy" ALTER COLUMN "rating_points" SET DEFAULT 300');
    await queryRunner.query('UPDATE "team_academy" SET "rating_points" = "rating" * 100');
    await queryRunner.query('ALTER TABLE "team_academy" DROP COLUMN "week_senior_apps"');
    await queryRunner.query('ALTER TABLE "team_academy" DROP CONSTRAINT IF EXISTS "CHK_team_academy_rating_points"');
    await queryRunner.query(
      'ALTER TABLE "team_academy" ADD CONSTRAINT "CHK_team_academy_rating_points" CHECK ("rating_points" BETWEEN 100 AND 500)',
    );
  }
}

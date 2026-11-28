import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 2026-11-28 — Team Morale, Match Attitude & Dynamic TeamPowerRating columns.
 *
 * Adds:
 *   - `team.morale` (0.00–10.99, neutral default 5.5)
 *   - `team.roster_power` (Best-11 instant strength anchor, default 40)
 *   - `team.perf_delta` (bounded match performance residual [-8, +8], default 0)
 *   - `match_tactics.match_attitude` ('relaxed' | 'normal' | 'all_out', default 'normal')
 *   - `match.home_power_snapshot` / `match.away_power_snapshot` (pre-lock snapshots)
 */
export class AddMoraleAndTeamPower1789770000000 implements MigrationInterface {
  name = 'AddMoraleAndTeamPower1789770000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "team" ADD COLUMN IF NOT EXISTS "morale" double precision NOT NULL DEFAULT 5.5`,
    );
    await queryRunner.query(
      `ALTER TABLE "team" ADD COLUMN IF NOT EXISTS "roster_power" double precision NOT NULL DEFAULT 40`,
    );
    await queryRunner.query(
      `ALTER TABLE "team" ADD COLUMN IF NOT EXISTS "perf_delta" double precision NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "match_tactics" ADD COLUMN IF NOT EXISTS "match_attitude" varchar(16) NOT NULL DEFAULT 'normal'`,
    );
    await queryRunner.query(
      `ALTER TABLE "match" ADD COLUMN IF NOT EXISTS "home_power_snapshot" double precision`,
    );
    await queryRunner.query(
      `ALTER TABLE "match" ADD COLUMN IF NOT EXISTS "away_power_snapshot" double precision`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "match" DROP COLUMN IF EXISTS "away_power_snapshot"`,
    );
    await queryRunner.query(
      `ALTER TABLE "match" DROP COLUMN IF EXISTS "home_power_snapshot"`,
    );
    await queryRunner.query(
      `ALTER TABLE "match_tactics" DROP COLUMN IF EXISTS "match_attitude"`,
    );
    await queryRunner.query(
      `ALTER TABLE "team" DROP COLUMN IF EXISTS "perf_delta"`,
    );
    await queryRunner.query(
      `ALTER TABLE "team" DROP COLUMN IF EXISTS "roster_power"`,
    );
    await queryRunner.query(
      `ALTER TABLE "team" DROP COLUMN IF EXISTS "morale"`,
    );
  }
}

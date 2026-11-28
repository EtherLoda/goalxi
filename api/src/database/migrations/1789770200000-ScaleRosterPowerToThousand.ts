import { MigrationInterface, QueryRunner } from 'typeorm';

export class ScaleRosterPowerToThousand1789770200000 implements MigrationInterface {
  name = 'ScaleRosterPowerToThousand1789770200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "team" ALTER COLUMN "roster_power" SET DEFAULT 400`,
    );
    // Rescale any rows still on the old 0–130 scale to the 0–1,000+ scale.
    await queryRunner.query(
      `UPDATE "team" SET "roster_power" = "roster_power" * 10 WHERE "roster_power" > 0 AND "roster_power" < 150`,
    );
    await queryRunner.query(
      `UPDATE "team" SET "perf_delta" = "perf_delta" * 10 WHERE "perf_delta" <> 0 AND ABS("perf_delta") <= 8`,
    );
    await queryRunner.query(
      `UPDATE "match" SET "home_power_snapshot" = "home_power_snapshot" * 10 WHERE "home_power_snapshot" IS NOT NULL AND "home_power_snapshot" < 150`,
    );
    await queryRunner.query(
      `UPDATE "match" SET "away_power_snapshot" = "away_power_snapshot" * 10 WHERE "away_power_snapshot" IS NOT NULL AND "away_power_snapshot" < 150`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "team" ALTER COLUMN "roster_power" SET DEFAULT 40`,
    );
    await queryRunner.query(
      `UPDATE "team" SET "roster_power" = "roster_power" / 10 WHERE "roster_power" >= 150`,
    );
    await queryRunner.query(
      `UPDATE "team" SET "perf_delta" = "perf_delta" / 10 WHERE ABS("perf_delta") > 8`,
    );
    await queryRunner.query(
      `UPDATE "match" SET "home_power_snapshot" = "home_power_snapshot" / 10 WHERE "home_power_snapshot" IS NOT NULL AND "home_power_snapshot" >= 150`,
    );
    await queryRunner.query(
      `UPDATE "match" SET "away_power_snapshot" = "away_power_snapshot" / 10 WHERE "away_power_snapshot" IS NOT NULL AND "away_power_snapshot" >= 150`,
    );
  }
}

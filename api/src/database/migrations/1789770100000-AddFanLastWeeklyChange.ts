import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFanLastWeeklyChange1789770100000 implements MigrationInterface {
  name = 'AddFanLastWeeklyChange1789770100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fan" ADD COLUMN IF NOT EXISTS "last_weekly_change" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fan" DROP COLUMN IF EXISTS "last_weekly_change"`,
    );
  }
}

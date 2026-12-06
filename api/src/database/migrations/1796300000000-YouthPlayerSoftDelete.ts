import { MigrationInterface, QueryRunner } from 'typeorm';

export class YouthPlayerSoftDelete1796300000000 implements MigrationInterface {
  name = 'YouthPlayerSoftDelete1796300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "youth_player" ADD COLUMN IF NOT EXISTS "deleted_at" timestamptz NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "youth_player" DROP COLUMN IF EXISTS "deleted_at"`,
    );
  }
}

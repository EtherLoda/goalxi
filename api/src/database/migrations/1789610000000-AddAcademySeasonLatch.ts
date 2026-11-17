import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAcademySeasonLatch1789610000000 implements MigrationInterface {
  name = 'AddAcademySeasonLatch1789610000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "team_academy" ADD COLUMN "last_rolled_season" integer NOT NULL DEFAULT 0',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "team_academy" DROP COLUMN "last_rolled_season"');
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPlayerJoinedTeamDay1789830000000 implements MigrationInterface {
  name = 'AddPlayerJoinedTeamDay1789830000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "player" ADD COLUMN IF NOT EXISTS "joined_team_day" integer`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "player" DROP COLUMN IF EXISTS "joined_team_day"`,
    );
  }
}

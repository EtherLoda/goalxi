import { MigrationInterface, QueryRunner } from 'typeorm';

export class PlayerPreviousClubSolidarity1796310000000
  implements MigrationInterface
{
  name = 'PlayerPreviousClubSolidarity1796310000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "player"
      ADD COLUMN IF NOT EXISTS "previous_club_id" integer,
      ADD COLUMN IF NOT EXISTS "previous_club_days" integer
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint
          WHERE conname = 'FK_player_previous_club'
        ) THEN
          ALTER TABLE "player"
          ADD CONSTRAINT "FK_player_previous_club"
          FOREIGN KEY ("previous_club_id") REFERENCES "team"("id")
          ON DELETE SET NULL;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "player"
      DROP CONSTRAINT IF EXISTS "FK_player_previous_club"
    `);
    await queryRunner.query(`
      ALTER TABLE "player"
      DROP COLUMN IF EXISTS "previous_club_days",
      DROP COLUMN IF EXISTS "previous_club_id"
    `);
  }
}

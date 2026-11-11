import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTrainingRosterLockAndRecentMatchMinutes1789100000000
  implements MigrationInterface
{
  name = 'AddTrainingRosterLockAndRecentMatchMinutes1789100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "player"
      ADD COLUMN IF NOT EXISTS "recent_match_minutes" integer NOT NULL DEFAULT 0
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "training_roster_lock" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "team_id" uuid NOT NULL,
        "season" integer NOT NULL,
        "week" integer NOT NULL,
        "locked_at" timestamptz NOT NULL,
        "stamina_intensity" double precision NOT NULL,
        "fitness_coach_bonus" double precision NOT NULL,
        "entries" jsonb NOT NULL DEFAULT '[]',
        "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_training_roster_lock_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_training_roster_lock_team_season_week"
          UNIQUE ("team_id", "season", "week")
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_training_roster_lock_team_id"
      ON "training_roster_lock" ("team_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "training_roster_lock"`);
    await queryRunner.query(`
      ALTER TABLE "player"
      DROP COLUMN IF EXISTS "recent_match_minutes"
    `);
  }
}

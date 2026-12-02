import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Enforce one `training_update` row per `(team_id, season, week)`.
 *
 * `1700000000024-AddTrainingUpdate` created a NON-unique index on
 * `(team_id, season, week)`, so PostgreSQL `ON CONFLICT DO NOTHING`
 * (`.orIgnore()`) in `TrainingProcessor` never detected conflicts and could
 * insert duplicate weekly reports on retries or replays.
 */
export class AddTrainingUpdateUniqueConstraint1789910000000
  implements MigrationInterface
{
  name = 'AddTrainingUpdateUniqueConstraint1789910000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Keep only the latest row per (team_id, season, week) before adding the
    // unique constraint so legacy databases with duplicate rows migrate cleanly.
    await queryRunner.query(`
      DELETE FROM "training_update" a
      USING "training_update" b
      WHERE a."team_id" = b."team_id"
        AND a."season" = b."season"
        AND a."week" = b."week"
        AND (
          a."updated_at" < b."updated_at"
          OR (a."updated_at" = b."updated_at" AND a."id" < b."id")
        )
    `);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_training_update_team_season_week"
    `);

    await queryRunner.query(`
      ALTER TABLE "training_update"
      ADD CONSTRAINT "UQ_training_update_team_season_week"
      UNIQUE ("team_id", "season", "week")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "training_update"
      DROP CONSTRAINT IF EXISTS "UQ_training_update_team_season_week"
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_training_update_team_season_week"
      ON "training_update" ("team_id", "season", "week")
    `);
  }
}

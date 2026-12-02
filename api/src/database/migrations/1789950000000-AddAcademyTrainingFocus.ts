import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds `training_focus` to `team_academy` so managers can choose one of the
 * four academy-wide training categories (`physical`, `attacking`, `defending`,
 * `goalkeeper`) independently of hiring a youth coach. Defaults to `physical`.
 */
export class AddAcademyTrainingFocus1789950000000
  implements MigrationInterface
{
  name = 'AddAcademyTrainingFocus1789950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "team_academy"
      ADD COLUMN IF NOT EXISTS "training_focus" varchar(20) NOT NULL DEFAULT 'physical'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "team_academy"
      DROP COLUMN IF EXISTS "training_focus"
    `);
  }
}

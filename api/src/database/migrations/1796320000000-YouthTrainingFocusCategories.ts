import { MigrationInterface, QueryRunner } from 'typeorm';

export class YouthTrainingFocusCategories1796320000000
  implements MigrationInterface
{
  name = 'YouthTrainingFocusCategories1796320000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "team_academy"
      SET "training_focus" = 'technical'
      WHERE "training_focus" IN ('attacking', 'defending', 'goalkeeper')
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Irreversible data normalization: legacy attacking/defending/goalkeeper
    // focuses were consolidated into the adaptive 'technical' category.
  }
}

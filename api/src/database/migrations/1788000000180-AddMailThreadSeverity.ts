import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Visual severity for system notices.
 *
 * Mail bodies stay plain text (no HTML); the mail UI uses this column to
 * tint warning threads amber and critical threads red.
 */
export class AddMailThreadSeverity1788000000180 implements MigrationInterface {
  name = 'AddMailThreadSeverity1788000000180';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mail_thread"
        ADD COLUMN "severity" character varying(16) NOT NULL DEFAULT 'info'
    `);

    await queryRunner.query(`
      ALTER TABLE "mail_thread"
        ADD CONSTRAINT "CHK_mail_thread_severity"
        CHECK ("severity" IN ('info', 'warning', 'critical'))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mail_thread"
        DROP CONSTRAINT "CHK_mail_thread_severity",
        DROP COLUMN "severity"
    `);
  }
}

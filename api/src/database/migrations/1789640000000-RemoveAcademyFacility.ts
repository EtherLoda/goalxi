import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Drop ~team_academy.facility_level~ (removed 2026-11-18).
 *
 * The column fed ~FACILITY_LEVEL_MULTIPLIER~ (Lv1 0.95 ... Lv5 1.15) straight
 * into ~computeYouthQuality~, right next to the youth coach (Lv5 = 1.20).
 * Two multipliers on the same weekly TP meant the two upgrade buttons did
 * the same thing, so the facility axis was removed outright rather than
 * retuned: training speed is the coach's job alone now
 * (~quality = academy x personality x coach~).
 *
 * ~down()~ restores the column and its range check; every existing row comes
 * back at level 1, which is the value the removed code wrote at founding.
 */
export class RemoveAcademyFacility1789640000000 implements MigrationInterface {
  name = 'RemoveAcademyFacility1789640000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "team_academy" DROP CONSTRAINT "CHK_team_academy_facility_level"`,
    );
    await queryRunner.query(`ALTER TABLE "team_academy" DROP COLUMN "facility_level"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "team_academy" ADD "facility_level" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "team_academy" ADD CONSTRAINT "CHK_team_academy_facility_level" CHECK ("facility_level" BETWEEN 1 AND 5)`,
    );
  }
}

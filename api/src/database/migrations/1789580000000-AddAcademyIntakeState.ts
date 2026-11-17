import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M1 — recruitment bookkeeping on the academy row.
 *
 * `intake_week` is the game-week key (season * 100 + week) of the last
 * intake we generated, so opening the signings page twice in one week
 * does not re-roll the same candidate pool. `draw_week` /
 * `draws_this_week` are the extra-draw budget (3 per week), reset when
 * the week key changes.
 */
export class AddAcademyIntakeState1789580000000 implements MigrationInterface {
    name = 'AddAcademyIntakeState1789580000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            'ALTER TABLE "team_academy" ADD COLUMN "intake_week" integer NOT NULL DEFAULT 0',
        );
        await queryRunner.query(
            'ALTER TABLE "team_academy" ADD COLUMN "draw_week" integer NOT NULL DEFAULT 0',
        );
        await queryRunner.query(
            'ALTER TABLE "team_academy" ADD COLUMN "draws_this_week" integer NOT NULL DEFAULT 0',
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('ALTER TABLE "team_academy" DROP COLUMN "draws_this_week"');
        await queryRunner.query('ALTER TABLE "team_academy" DROP COLUMN "draw_week"');
        await queryRunner.query('ALTER TABLE "team_academy" DROP COLUMN "intake_week"');
    }
}
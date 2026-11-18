import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Add ~youth_player.specialty_revealed~ (2026-11-18).
 *
 * A scout call now reports the candidate's skills as plain numbers, but his
 * innate specialty only surfaces half the time: a scout who does not spot it
 * leaves the manager guessing. The flag is written when the candidate is
 * generated (~buildCandidateOnce~) and forced to true on signing and on the
 * founding squad, so the dossier always shows an academy player's specialty.
 *
 * Back-fill: every row that already exists was created before the gate and
 * was displayed unconditionally, so ~up()~ marks them all revealed.
 */
export class AddSpecialtyReveal1789660000000 implements MigrationInterface {
  name = 'AddSpecialtyReveal1789660000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "youth_player" ADD "specialty_revealed" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`UPDATE "youth_player" SET "specialty_revealed" = true`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "youth_player" DROP COLUMN "specialty_revealed"`);
  }
}

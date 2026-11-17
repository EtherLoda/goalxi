import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M1 — the three training slots (D14) live on the academy row.
 *
 * Stored as a jsonb array of player ids rather than a join table because:
 *  - the list is capped at three, so it is never queried on its own;
 *  - slots are re-picked every week and have no history of their own
 *    (the history is youth_training_log, which records who actually
 *    trained and on what skill);
 *  - a join table would need its own ordering column just to answer
 *    "which slot is player X in", which the array index already answers.
 *
 * Entries are player ids (integer), matching player.id. The tick treats
 * an id that no longer belongs to the academy as an empty slot.
 */
export class AddAcademyTrainingSlots1789570000000 implements MigrationInterface {
  name = 'AddAcademyTrainingSlots1789570000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "team_academy"
        ADD COLUMN "slot_player_ids" jsonb NOT NULL DEFAULT '[]'::jsonb
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "team_academy" DROP COLUMN "slot_player_ids"`,
    );
  }
}

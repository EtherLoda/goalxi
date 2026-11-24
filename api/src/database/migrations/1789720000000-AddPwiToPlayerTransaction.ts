import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 2026-11-24 — record the player's PWI and exact age at the moment of a transfer, for the
 * transfer history on the player page. Existing rows stay NULL: the value
 * at the time of sale is gone.
 */
export class AddPwiToPlayerTransaction1789720000000 implements MigrationInterface {
  name = 'AddPwiToPlayerTransaction1789720000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "player_transaction" ADD "pwi" integer');
    await queryRunner.query('ALTER TABLE "player_transaction" ADD "age_days" integer');
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "ix_player_transaction_player" ON "player_transaction" ("player_id", "transaction_date")',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "ix_player_transaction_player"');
    await queryRunner.query('ALTER TABLE "player_transaction" DROP COLUMN "age_days"');
    await queryRunner.query('ALTER TABLE "player_transaction" DROP COLUMN "pwi"');
  }
}

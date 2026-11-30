import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPlayerMotherClubId1789840000000 implements MigrationInterface {
  name = 'AddPlayerMotherClubId1789840000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "player" ADD COLUMN IF NOT EXISTS "mother_club_id" uuid`,
    );

    // 1. Academy products with a sell-on clause carry their producing club directly.
    await queryRunner.query(`
      UPDATE "player"
      SET "mother_club_id" = "sell_on_team_id"
      WHERE "mother_club_id" IS NULL
        AND "sell_on_team_id" IS NOT NULL
    `);

    // 2. Previously transferred players: earliest recorded seller is the mother club.
    await queryRunner.query(`
      UPDATE "player" p
      SET "mother_club_id" = first_tx."from_team_id"
      FROM (
        SELECT DISTINCT ON ("player_id") "player_id", "from_team_id"
        FROM "player_transaction"
        ORDER BY "player_id", "transaction_date" ASC, "id" ASC
      ) AS first_tx
      WHERE p."id" = first_tx."player_id"
        AND p."mother_club_id" IS NULL
    `);

    // 3. Remaining players with no transfer history are still at their mother club.
    await queryRunner.query(`
      UPDATE "player"
      SET "mother_club_id" = "team_id"
      WHERE "mother_club_id" IS NULL
        AND "team_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "player" DROP COLUMN IF EXISTS "mother_club_id"`,
    );
  }
}

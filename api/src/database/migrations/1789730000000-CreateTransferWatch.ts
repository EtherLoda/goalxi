import { MigrationInterface, QueryRunner } from 'typeorm';

/** 2026-11-24 — transfer interest list (意向), stored server-side. */
export class CreateTransferWatch1789730000000 implements MigrationInterface {
  name = 'CreateTransferWatch1789730000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "transfer_watch" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "team_id" uuid NOT NULL,
        "auction_id" uuid NOT NULL,
        "player_id" integer NOT NULL,
        "player_name" character varying NOT NULL,
        "age" smallint NOT NULL,
        "age_days" smallint,
        "position" character varying(8),
        "is_goalkeeper" boolean NOT NULL DEFAULT false,
        "seller_team_name" character varying,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_transfer_watch_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_transfer_watch_team" FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "ux_transfer_watch_team_auction" ON "transfer_watch" ("team_id", "auction_id")`,
    );
    await queryRunner.query(`CREATE INDEX "ix_transfer_watch_team" ON "transfer_watch" ("team_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "transfer_watch"`);
  }
}

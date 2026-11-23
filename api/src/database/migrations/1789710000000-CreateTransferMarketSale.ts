import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 2026-11-23 — transfer compare P0 (docs/design/transfer-compare-plan.md §3).
 *
 * One row per completed auction, frozen at the moment of sale, so the
 * comparison never reads a player's *current* skills. Written inside the
 * settlement transaction; `transfer_transaction_id` is unique so a
 * redelivered settlement job cannot write twice.
 */
export class CreateTransferMarketSale1789710000000 implements MigrationInterface {
  name = 'CreateTransferMarketSale1789710000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "transfer_market_sale" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "transfer_transaction_id" uuid NOT NULL,
        "auction_id" uuid NOT NULL,
        "player_id" integer NOT NULL,
        "player_name" character varying NOT NULL,
        "seller_team_id" uuid NOT NULL,
        "seller_team_name" character varying NOT NULL,
        "buyer_team_id" uuid NOT NULL,
        "buyer_team_name" character varying NOT NULL,
        "price" integer NOT NULL,
        "start_price" integer NOT NULL,
        "bid_count" smallint NOT NULL,
        "distinct_bidders" smallint NOT NULL,
        "season" integer NOT NULL,
        "game_day" integer NOT NULL,
        "settled_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "age_days" integer NOT NULL,
        "is_goalkeeper" boolean NOT NULL,
        "position" character varying(8),
        "position_group" character varying(4) NOT NULL,
        "skills" jsonb NOT NULL,
        "top_skills" character varying array NOT NULL,
        "pace" numeric(4,2),
        "strength" numeric(4,2),
        "finishing" numeric(4,2),
        "passing" numeric(4,2),
        "dribbling" numeric(4,2),
        "defending" numeric(4,2),
        "positioning" numeric(4,2),
        "composure" numeric(4,2),
        "reflexes" numeric(4,2),
        "handling" numeric(4,2),
        "aerial" numeric(4,2),
        "potential_ability" integer NOT NULL,
        "potential_level" smallint NOT NULL,
        "core_specialty" character varying(32),
        "core_specialty_tier" character varying(8),
        "specialty" character varying(50),
        "experience" real NOT NULL DEFAULT 0,
        "injured" boolean NOT NULL DEFAULT false,
        "flags" integer NOT NULL DEFAULT 0,
        "excluded" boolean NOT NULL DEFAULT false,
        "approximate" boolean NOT NULL DEFAULT false,
        "snapshot_version" smallint NOT NULL DEFAULT 1,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PK_transfer_market_sale_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_transfer_market_sale_tx" FOREIGN KEY ("transfer_transaction_id")
          REFERENCES "transfer_transaction"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_transfer_market_sale_group" CHECK ("position_group" IN ('GK', 'OUT')),
        CONSTRAINT "CHK_transfer_market_sale_level" CHECK ("potential_level" BETWEEN 0 AND 20)
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX "ux_tms_tx" ON "transfer_market_sale" ("transfer_transaction_id")',
    );
    await queryRunner.query(
      'CREATE INDEX "ix_tms_lookup" ON "transfer_market_sale" ("position_group", "game_day")',
    );
    await queryRunner.query(
      'CREATE INDEX "ix_tms_age" ON "transfer_market_sale" ("position_group", "age_days")',
    );
    await queryRunner.query(
      'CREATE INDEX "ix_tms_pot" ON "transfer_market_sale" ("position_group", "potential_level")',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "transfer_market_sale"');
  }
}

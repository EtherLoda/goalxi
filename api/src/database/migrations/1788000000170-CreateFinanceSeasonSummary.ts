import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-team, per-completed-season financial summary.
 *
 * The finance history page used to derive season totals from the raw
 * `transaction` ledger, which meant the in-progress season showed up as if
 * it were history. Instead, one immutable summary row is written when a
 * season ends (the next season's week-1 transition, plus a backfill for
 * seasons that finished before this feature existed), and history reads
 * only these rows.
 *
 * Amounts are positive magnitudes (expense columns store `abs(amount)`), so
 * the UI never has to handle ledger signs.
 */
export class CreateFinanceSeasonSummary1788000000170
  implements MigrationInterface
{
  name = 'CreateFinanceSeasonSummary1788000000170';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "finance_season_summary" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "team_id" uuid NOT NULL,
        "season" integer NOT NULL,
        "total_income" integer NOT NULL DEFAULT 0,
        "total_expense" integer NOT NULL DEFAULT 0,
        "net" integer NOT NULL DEFAULT 0,
        "ticket_income" integer NOT NULL DEFAULT 0,
        "sponsorship" integer NOT NULL DEFAULT 0,
        "prize_money" integer NOT NULL DEFAULT 0,
        "transfer_in" integer NOT NULL DEFAULT 0,
        "other_income" integer NOT NULL DEFAULT 0,
        "wages" integer NOT NULL DEFAULT 0,
        "staff_expenses" integer NOT NULL DEFAULT 0,
        "youth_team" integer NOT NULL DEFAULT 0,
        "transfer_out" integer NOT NULL DEFAULT 0,
        "other_expense" integer NOT NULL DEFAULT 0,
        "generated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_finance_season_summary_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_finance_season_summary_team_season"
          UNIQUE ("team_id", "season"),
        CONSTRAINT "FK_finance_season_summary_team_id"
          FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_finance_season_summary_season"
        ON "finance_season_summary" ("season")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "finance_season_summary"`);
  }
}

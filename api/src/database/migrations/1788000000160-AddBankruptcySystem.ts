import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bankruptcy MVP.
 *
 * One audit/outbox table (`bankruptcy_event`) plus per-team financial-health
 * columns and the user cooldown timestamp. There is deliberately no separate
 * `team_financial_state` table: the team row is already the row locked during
 * conversion, so status lives next to `is_bot`.
 */
export class AddBankruptcySystem1788000000160 implements MigrationInterface {
  name = 'AddBankruptcySystem1788000000160';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "team"
        ADD COLUMN "financial_status" character varying(16) NOT NULL DEFAULT 'healthy',
        ADD COLUMN "floor_weeks" integer NOT NULL DEFAULT 0,
        ADD COLUMN "last_evaluated_season" integer,
        ADD COLUMN "last_evaluated_week" integer,
        ADD COLUMN "warning_sent_season" integer,
        ADD COLUMN "critical_sent_season" integer
    `);

    await queryRunner.query(`
      ALTER TABLE "team"
        ADD CONSTRAINT "CHK_team_financial_status"
          CHECK ("financial_status" IN ('healthy', 'warning', 'critical', 'bankrupt')),
        ADD CONSTRAINT "CHK_team_floor_weeks"
          CHECK ("floor_weeks" >= 0)
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_team_financial_status"
        ON "team" ("financial_status")
        WHERE "financial_status" <> 'healthy'
    `);

    await queryRunner.query(`
      ALTER TABLE "user"
        ADD COLUMN "bankruptcy_until" TIMESTAMP WITH TIME ZONE
    `);

    await queryRunner.query(`
      CREATE TABLE "bankruptcy_event" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "team_id" uuid NOT NULL,
        "user_id" uuid,
        "season" integer NOT NULL,
        "week" integer NOT NULL,
        "kind" character varying(16) NOT NULL,
        "balance" integer NOT NULL,
        "debt" integer NOT NULL DEFAULT 0,
        "expenses_due" integer NOT NULL DEFAULT 0,
        "expenses_paid" integer NOT NULL DEFAULT 0,
        "capped" boolean NOT NULL DEFAULT false,
        "mail_status" character varying(16) NOT NULL DEFAULT 'pending',
        "mail_thread_id" uuid,
        "mail_error" text,
        "mail_attempts" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_bankruptcy_event_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_bankruptcy_event_team_user_season_week_kind"
          UNIQUE ("team_id", "user_id", "season", "week", "kind"),
        CONSTRAINT "CHK_bankruptcy_event_kind"
          CHECK ("kind" IN ('warning', 'critical', 'bankruptcy')),
        CONSTRAINT "CHK_bankruptcy_event_mail_status"
          CHECK ("mail_status" IN ('pending', 'sent', 'failed', 'skipped')),
        CONSTRAINT "FK_bankruptcy_event_team_id"
          FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_bankruptcy_event_user_id"
          FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_bankruptcy_event_user_created"
        ON "bankruptcy_event" ("user_id", "created_at" DESC)
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_bankruptcy_event_mail_retry"
        ON "bankruptcy_event" ("mail_status", "created_at")
        WHERE "mail_status" IN ('pending', 'failed')
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "bankruptcy_event"`);
    await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "bankruptcy_until"`);
    await queryRunner.query(`DROP INDEX "IDX_team_financial_status"`);
    await queryRunner.query(`
      ALTER TABLE "team"
        DROP CONSTRAINT "CHK_team_floor_weeks",
        DROP CONSTRAINT "CHK_team_financial_status",
        DROP COLUMN "critical_sent_season",
        DROP COLUMN "warning_sent_season",
        DROP COLUMN "last_evaluated_week",
        DROP COLUMN "last_evaluated_season",
        DROP COLUMN "floor_weeks",
        DROP COLUMN "financial_status"
    `);
  }
}

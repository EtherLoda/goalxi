import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M0 — `youth_training_log`: one row per youth player per week.
 *
 * Why a log and not a column on `player`: the weekly tick needs to answer
 * "which of the three slots did he hold, which skill was rolled, and why did
 * the cap clip him" *after* the fact, and the answer must survive a settings
 * retune. `breakdown` (jsonb) stores the multipliers that were in force at
 * grant time, so a later balance change cannot rewrite history.
 *
 * `slot_index` is nullable on purpose: a row with `slot_index IS NULL`
 * means "on the roster, outside the three slots, earned 0 TP". Storing that
 * as a missing row instead would make "did not train" indistinguishable from
 * "no data yet".
 *
 * Deliberately NOT unique on (player_id, season, week): a re-run of the
 * weekly tick is allowed to correct the previous row (and the service does
 * an upsert), and a unique constraint would turn a repair into a hard 500.
 */
export class AddYouthTrainingLog1789510000000 implements MigrationInterface {
  name = 'AddYouthTrainingLog1789510000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "youth_training_log" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "player_id" integer NOT NULL,
        "team_id" uuid NOT NULL,
        "season" integer NOT NULL,
        "week" integer NOT NULL,
        "slot_index" integer,
        "skill_key" character varying(32),
        "exposure_minutes" integer NOT NULL DEFAULT 0,
        "tp_granted" double precision NOT NULL DEFAULT 0,
        "breakdown" jsonb,
        CONSTRAINT "PK_youth_training_log_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_youth_training_log_slot_index"
          CHECK ("slot_index" IS NULL OR "slot_index" >= 0),
        CONSTRAINT "CHK_youth_training_log_exposure_non_negative"
          CHECK ("exposure_minutes" >= 0),
        CONSTRAINT "CHK_youth_training_log_tp_non_negative"
          CHECK ("tp_granted" >= 0),
        CONSTRAINT "FK_youth_training_log_player_id"
          FOREIGN KEY ("player_id") REFERENCES "player"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_youth_training_log_team_id"
          FOREIGN KEY ("team_id") REFERENCES "team"("id")
          ON DELETE CASCADE
      )
    `);

    // The player history view: "what did this kid train, week by week".
    await queryRunner.query(`
      CREATE INDEX "IDX_youth_training_log_player_week"
        ON "youth_training_log" ("player_id", "season", "week")
    `);

    // The academy dashboard: "who trained this week, and who was left out".
    await queryRunner.query(`
      CREATE INDEX "IDX_youth_training_log_team_week"
        ON "youth_training_log" ("team_id", "season", "week")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "youth_training_log"`);
  }
}

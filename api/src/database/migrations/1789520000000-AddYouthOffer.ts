import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M0 — `youth_offer`: the intake inbox.
 *
 * A candidate is already a `player` row (`is_youth = true`, `team_id =
 * NULL`) so the same fog/reveal rules apply before the manager signs him.
 * This table only carries the commercial and timebox state, which keeps the
 * candidate's skill truth on exactly one row.
 *
 * `player_id` is UNIQUE: a candidate is offered once. If the manager
 * declines (or the offer expires at the end of the game week) the row is
 * marked `declined`, not deleted — "I passed on him" is information the
 * intake ledger should keep.
 */
export class AddYouthOffer1789520000000 implements MigrationInterface {
  name = 'AddYouthOffer1789520000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "youth_offer" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "team_id" uuid NOT NULL,
        "player_id" integer NOT NULL,
        "age_weeks" integer NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'open',
        CONSTRAINT "PK_youth_offer_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_youth_offer_status"
          CHECK ("status" IN ('open', 'signed', 'declined')),
        CONSTRAINT "CHK_youth_offer_age_weeks_non_negative"
          CHECK ("age_weeks" >= 0),
        CONSTRAINT "FK_youth_offer_team_id"
          FOREIGN KEY ("team_id") REFERENCES "team"("id")
          ON DELETE CASCADE,
        CONSTRAINT "FK_youth_offer_player_id"
          FOREIGN KEY ("player_id") REFERENCES "player"("id")
          ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX "IDX_youth_offer_team_status"
        ON "youth_offer" ("team_id", "status")
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_youth_offer_player_id"
        ON "youth_offer" ("player_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "youth_offer"`);
  }
}

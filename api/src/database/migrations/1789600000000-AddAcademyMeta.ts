import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 M3 (meta) — academy rating progress, promises, sell-on clauses and
 * the academy hall of fame.
 *
 * Rating: `team_academy.rating` stays the integer star tier the UI renders, but
 * it is now derived from `rating_points` (hundredths of a star, 100..500).
 * The season formula awards fractional progress (0.2 per promotion, 0.01 per
 * starter appearance, 0.05 per youth win, -0.1 per broken promise); storing the
 * carry avoids the round-to-zero trap of updating the integer star directly.
 *
 * Promises: one open promise per player, enforced by a partial unique index.
 * `progress` counts youth starts for `appearances` and is resolved on promotion
 * for `promotion`. Breaches are counted on the academy so the rating formula can
 * see them.
 *
 * Sell-on: a club that sells an academy product keeps 15% of that player's next
 * sale for three seasons. The clause lives on the player row (the holder moves
 * with the player) and is paid out by the transfer settlement worker.
 *
 * Hall of fame: this repository has no senior retirement, so an academy product
 * is inducted when they are promoted (a record of who came through the academy),
 * with senior appearances kept up to date at induction time. See the M3 notes in
 * docs/design/youth-academy-dev-plan.md.
 */
export class AddAcademyMeta1789600000000 implements MigrationInterface {
  name = 'AddAcademyMeta1789600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      [
        'ALTER TABLE "team_academy"',
        '  ADD COLUMN "rating_points" integer NOT NULL DEFAULT 300,',
        '  ADD COLUMN "season_promotions" integer NOT NULL DEFAULT 0,',
        '  ADD COLUMN "season_starter_apps" integer NOT NULL DEFAULT 0,',
        '  ADD COLUMN "season_youth_wins" integer NOT NULL DEFAULT 0,',
        '  ADD COLUMN "season_breaches" integer NOT NULL DEFAULT 0,',
        '  ADD CONSTRAINT "CHK_team_academy_rating_points" CHECK ("rating_points" BETWEEN 100 AND 500)',
      ].join('\n'),
    );
    await queryRunner.query(
      'UPDATE "team_academy" SET "rating_points" = "rating" * 100',
    );

    await queryRunner.query(
      [
        'ALTER TABLE "player"',
        '  ADD COLUMN "sell_on_team_id" uuid,',
        '  ADD COLUMN "sell_on_pct" smallint,',
        '  ADD COLUMN "sell_on_expires_season" integer,',
        '  ADD CONSTRAINT "FK_player_sell_on_team_id"',
        '    FOREIGN KEY ("sell_on_team_id") REFERENCES "team"("id") ON DELETE SET NULL,',
        '  ADD CONSTRAINT "CHK_player_sell_on_pct" CHECK ("sell_on_pct" IS NULL OR "sell_on_pct" BETWEEN 1 AND 100)',
      ].join('\n'),
    );

    await queryRunner.query(
      [
        'CREATE TABLE "youth_promise" (',
        '  "id" uuid NOT NULL DEFAULT uuid_generate_v4(),',
        '  "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),',
        '  "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),',
        '  "player_id" integer NOT NULL,',
        '  "team_id" uuid NOT NULL,',
        '  "season" integer NOT NULL,',
        '  "type" varchar(16) NOT NULL,',
        '  "target" integer NOT NULL,',
        '  "progress" integer NOT NULL DEFAULT 0,',
        '  "status" varchar(16) NOT NULL DEFAULT \'open\',',
        '  "made_week" integer NOT NULL,',
        '  "resolved_week" integer,',
        '  CONSTRAINT "PK_youth_promise_id" PRIMARY KEY ("id"),',
        '  CONSTRAINT "CHK_youth_promise_type" CHECK ("type" IN (\'appearances\', \'promotion\')),',
        '  CONSTRAINT "CHK_youth_promise_status" CHECK ("status" IN (\'open\', \'fulfilled\', \'broken\', \'cancelled\')),',
        '  CONSTRAINT "CHK_youth_promise_target" CHECK ("target" BETWEEN 1 AND 40)',
        '    , CONSTRAINT "FK_youth_promise_player_id"',
        '    FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE CASCADE,',
        '  CONSTRAINT "FK_youth_promise_team_id"',
        '    FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE',
        ')',
      ].join('\n'),
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_youth_promise_open_player" ON "youth_promise" ("player_id") WHERE "status" = \'open\'',
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_youth_promise_team_status" ON "youth_promise" ("team_id", "status")',
    );

    await queryRunner.query(
      [
        'CREATE TABLE "academy_hall_of_fame" (',
        '  "id" uuid NOT NULL DEFAULT uuid_generate_v4(),',
        '  "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),',
        '  "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),',
        '  "team_id" uuid NOT NULL,',
        '  "player_id" integer,',
        '  "player_name" varchar(80) NOT NULL,',
        '  "position" varchar(8),',
        '  "promoted_season" integer NOT NULL,',
        '  "debut_day" integer,',
        '  "appearances" integer NOT NULL DEFAULT 0,',
        '  "goals" integer NOT NULL DEFAULT 0,',
        '  CONSTRAINT "PK_academy_hall_of_fame_id" PRIMARY KEY ("id"),',
        '  CONSTRAINT "FK_academy_hall_of_fame_team_id"',
        '    FOREIGN KEY ("team_id") REFERENCES "team"("id") ON DELETE CASCADE,',
        '  CONSTRAINT "FK_academy_hall_of_fame_player_id"',
        '    FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE SET NULL',
        ')',
      ].join('\n'),
    );
    await queryRunner.query(
      'CREATE INDEX "IDX_academy_hall_of_fame_team" ON "academy_hall_of_fame" ("team_id", "promoted_season")',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX "UQ_academy_hall_of_fame_team_player" ON "academy_hall_of_fame" ("team_id", "player_id") WHERE "player_id" IS NOT NULL',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "academy_hall_of_fame"');
    await queryRunner.query('DROP TABLE IF EXISTS "youth_promise"');
    await queryRunner.query(
      [
        'ALTER TABLE "player"',
        '  DROP CONSTRAINT IF EXISTS "CHK_player_sell_on_pct",',
        '  DROP CONSTRAINT IF EXISTS "FK_player_sell_on_team_id",',
        '  DROP COLUMN IF EXISTS "sell_on_expires_season",',
        '  DROP COLUMN IF EXISTS "sell_on_pct",',
        '  DROP COLUMN IF EXISTS "sell_on_team_id"',
      ].join('\n'),
    );
    await queryRunner.query(
      [
        'ALTER TABLE "team_academy"',
        '  DROP CONSTRAINT IF EXISTS "CHK_team_academy_rating_points",',
        '  DROP COLUMN IF EXISTS "season_breaches",',
        '  DROP COLUMN IF EXISTS "season_youth_wins",',
        '  DROP COLUMN IF EXISTS "season_starter_apps",',
        '  DROP COLUMN IF EXISTS "season_promotions",',
        '  DROP COLUMN IF EXISTS "rating_points"',
      ].join('\n'),
    );
  }
}

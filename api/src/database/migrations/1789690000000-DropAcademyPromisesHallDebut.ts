import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 2026-11-23 — remove three academy features.
 *
 *  - promises (`youth_promise`, `team_academy.season_breaches`),
 *  - the hall of fame (`academy_hall_of_fame`),
 *  - the debut-day stamp (`player.academy_debut_day`).
 *
 * A promotion now leaves exactly one trace: a `YOUTH_PROMOTED` inbox notice.
 * `player.academy_product` stays — senior appearances by a graduate still
 * feed the academy's rating.
 *
 * down() recreates empty tables/columns with the shape of 1789600000000 /
 * 1789590000000; the dropped rows are not restored.
 */
export class DropAcademyPromisesHallDebut1789690000000 implements MigrationInterface {
  name = 'DropAcademyPromisesHallDebut1789690000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "youth_promise"');
    await queryRunner.query('DROP TABLE IF EXISTS "academy_hall_of_fame"');
    await queryRunner.query('ALTER TABLE "team_academy" DROP COLUMN IF EXISTS "season_breaches"');
    await queryRunner.query('ALTER TABLE "player" DROP COLUMN IF EXISTS "academy_debut_day"');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "player" ADD COLUMN IF NOT EXISTS "academy_debut_day" integer');
    await queryRunner.query(
      'ALTER TABLE "team_academy" ADD COLUMN IF NOT EXISTS "season_breaches" integer NOT NULL DEFAULT 0',
    );
    await queryRunner.query(
      [
        'CREATE TABLE IF NOT EXISTS "academy_hall_of_fame" (',
        '  "id" uuid NOT NULL DEFAULT uuid_generate_v4(),',
        '  "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),',
        '  "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),',
        '  "team_id" uuid NOT NULL REFERENCES "team"("id") ON DELETE CASCADE,',
        '  "player_id" integer REFERENCES "player"("id") ON DELETE SET NULL,',
        '  "player_name" varchar(80) NOT NULL,',
        '  "position" varchar(8),',
        '  "promoted_season" integer NOT NULL,',
        '  "debut_day" integer,',
        '  "appearances" integer NOT NULL DEFAULT 0,',
        '  "goals" integer NOT NULL DEFAULT 0,',
        '  CONSTRAINT "PK_academy_hall_of_fame_id" PRIMARY KEY ("id")',
        ')',
      ].join('\n'),
    );
    await queryRunner.query(
      [
        'CREATE TABLE IF NOT EXISTS "youth_promise" (',
        '  "id" uuid NOT NULL DEFAULT uuid_generate_v4(),',
        '  "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),',
        '  "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),',
        '  "player_id" integer REFERENCES "youth_player"("id") ON DELETE SET NULL,',
        '  "player_name" varchar(80),',
        '  "team_id" uuid NOT NULL REFERENCES "team"("id") ON DELETE CASCADE,',
        '  "season" integer NOT NULL,',
        '  "type" varchar(16) NOT NULL,',
        '  "target" integer NOT NULL,',
        '  "progress" integer NOT NULL DEFAULT 0,',
        '  "status" varchar(16) NOT NULL DEFAULT \'open\',',
        '  "made_week" integer NOT NULL,',
        '  "resolved_week" integer,',
        '  CONSTRAINT "PK_youth_promise_id" PRIMARY KEY ("id")',
        ')',
      ].join('\n'),
    );
  }
}

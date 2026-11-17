import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RFC 0002 addendum (2026-11-17): youth players get their own table.
 *
 * Why split: an academy has its own identity (name, rename), and a youth
 * row has none of the senior columns (form, stamina, wage, contract,
 * career stats, match minutes, PWI inputs). Keeping both in `player` forced
 * every youth query to carry columns that must never be shown and every
 * senior query to filter is_youth = false.
 *
 * Lossless for existing dev data: ids are preserved, so
 * `youth_training_log` / `youth_offer` / `youth_promise` keep pointing at
 * the same rows after the FK is repointed. `down()` is destructive — youth
 * rows cannot be merged back into `player` without inventing senior columns.
 */
export class SplitYouthPlayers1789630000000 implements MigrationInterface {
  name = 'SplitYouthPlayers1789630000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const createSql = [
      'CREATE TABLE "youth_player" (',
      '  "id" SERIAL NOT NULL,',
      '  "academy_id" uuid,',
      '  "name" varchar(80) NOT NULL,',
      '  "nationality" varchar(2),',
      '  "position" varchar(8),',
      '  "is_goalkeeper" boolean NOT NULL DEFAULT false,',
      '  "current_skills" jsonb NOT NULL DEFAULT \'{}\'::jsonb,',
      '  "potential_skills" jsonb NOT NULL DEFAULT \'{}\'::jsonb,',
      '  "potential_ability" integer NOT NULL DEFAULT 50,',
      '  "core_specialty" varchar(32),',
      '  "core_specialty_tier" varchar(8),',
      '  "youth_fog" jsonb NOT NULL DEFAULT \'{}\'::jsonb,',
      '  "potential_revealed" boolean NOT NULL DEFAULT false,',
      '  "created_day" integer NOT NULL DEFAULT 0,',
      '  "created_at" timestamptz NOT NULL DEFAULT now(),',
      '  "updated_at" timestamptz NOT NULL DEFAULT now(),',
      '  CONSTRAINT "PK_youth_player_id" PRIMARY KEY ("id"),',
      '  CONSTRAINT "CHK_youth_player_potential_ability" CHECK ("potential_ability" BETWEEN 0 AND 100),',
      '  CONSTRAINT "FK_youth_player_academy_id" FOREIGN KEY ("academy_id") REFERENCES "team_academy"("id") ON DELETE CASCADE',
      ')',
    ].join('\n');
    await queryRunner.query(createSql);
    await queryRunner.query(
      'CREATE INDEX "IDX_youth_player_academy" ON "youth_player" ("academy_id")',
    );

    // Preserve the ids so the three youth-side tables keep their FKs intact.
    const copySql = [
      'INSERT INTO "youth_player" (',
      '  "id", "academy_id", "name", "nationality", "position",',
      '  "is_goalkeeper", "current_skills", "potential_skills",',
      '  "potential_ability", "core_specialty", "core_specialty_tier",',
      '  "youth_fog", "potential_revealed", "created_day",',
      '  "created_at", "updated_at"',
      ')',
      'SELECT',
      '  p."id", ta."id", p."name", p."nationality", p."position",',
      '  p."is_goalkeeper", p."current_skills", p."potential_skills",',
      '  p."potential_ability", p."core_specialty", p."core_specialty_tier",',
      '  p."youth_fog", p."potential_revealed", p."created_day",',
      '  p."created_at", p."updated_at"',
      'FROM "player" p',
      'LEFT JOIN "team_academy" ta ON ta."team_id" = p."team_id"',
      'WHERE p."is_youth" = true',
    ].join('\n');
    await queryRunner.query(copySql);
    await queryRunner.query(
      'SELECT setval(pg_get_serial_sequence(\'youth_player\', \'id\'), GREATEST((SELECT COALESCE(MAX("id"), 0) FROM "youth_player"), 1))',
    );

    await queryRunner.query(
      'ALTER TABLE "youth_training_log" DROP CONSTRAINT "FK_youth_training_log_player_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_training_log" ADD CONSTRAINT "FK_youth_training_log_player_id" FOREIGN KEY ("player_id") REFERENCES "youth_player"("id") ON DELETE CASCADE',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_offer" DROP CONSTRAINT "FK_youth_offer_player_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_offer" ADD CONSTRAINT "FK_youth_offer_player_id" FOREIGN KEY ("player_id") REFERENCES "youth_player"("id") ON DELETE CASCADE',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_promise" ADD COLUMN "player_name" varchar(80) NOT NULL DEFAULT \'\'',
    );
    await queryRunner.query(
      'UPDATE "youth_promise" yp SET "player_name" = p."name" FROM "player" p WHERE p."id" = yp."player_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_promise" DROP CONSTRAINT "FK_youth_promise_player_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_promise" ALTER COLUMN "player_id" DROP NOT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_promise" ADD CONSTRAINT "FK_youth_promise_player_id" FOREIGN KEY ("player_id") REFERENCES "youth_player"("id") ON DELETE SET NULL',
    );

    // The senior table no longer stores youth rows.
    await queryRunner.query('DELETE FROM "player" WHERE "is_youth" = true');

    // The academy's own name (null falls back to the senior club's name).
    await queryRunner.query('ALTER TABLE "team_academy" ADD COLUMN "name" varchar(80)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "team_academy" DROP COLUMN IF EXISTS "name"');
    await queryRunner.query('DELETE FROM "youth_training_log"');
    await queryRunner.query('DELETE FROM "youth_offer"');
    await queryRunner.query('DELETE FROM "youth_promise"');
    await queryRunner.query(
      'ALTER TABLE "youth_promise" DROP CONSTRAINT IF EXISTS "FK_youth_promise_player_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_promise" ALTER COLUMN "player_id" SET NOT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_promise" ADD CONSTRAINT "FK_youth_promise_player_id" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE CASCADE',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_promise" DROP COLUMN IF EXISTS "player_name"',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_training_log" DROP CONSTRAINT IF EXISTS "FK_youth_training_log_player_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_training_log" ADD CONSTRAINT "FK_youth_training_log_player_id" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE CASCADE',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_offer" DROP CONSTRAINT IF EXISTS "FK_youth_offer_player_id"',
    );
    await queryRunner.query(
      'ALTER TABLE "youth_offer" ADD CONSTRAINT "FK_youth_offer_player_id" FOREIGN KEY ("player_id") REFERENCES "player"("id") ON DELETE CASCADE',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "youth_player"');
  }
}

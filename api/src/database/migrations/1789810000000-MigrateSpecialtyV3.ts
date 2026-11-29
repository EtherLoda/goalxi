import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Specialty v3 lossless code migration (Phase 1).
 *
 * Retires the 3 v2 codes merged into the 9 universal specialties:
 *   - `SAVING_MASTER`  → `WALL`
 *   - `SWEEPER_KEEPER` → `SPEEDSTER`
 *   - `CROSSER`        → `SPEEDSTER` when `pace > passing`, else `PLAYMAKER`
 *
 * Updates all 4 tables that persist `core_specialty`:
 *   1. `player` (`core_specialty` + legacy `specialty` mirror)
 *   2. `youth_player` (`core_specialty`)
 *   3. `scout_candidate` (`player_data->>'coreSpecialty'` + `abilities`)
 *   4. `transfer_market_sale` (`core_specialty` + legacy `specialty`)
 *
 * Historical `match_event.specialty_contributions` rows are intentionally left
 * untouched; the frontend renders legacy v2 rows backwards-compatibly.
 */
export class MigrateSpecialtyV3178981000000 implements MigrationInterface {
  name = 'MigrateSpecialtyV3178981000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. player.core_specialty + player.specialty
    await queryRunner.query(`
      UPDATE "player"
      SET "core_specialty" = 'WALL'
      WHERE "core_specialty" = 'SAVING_MASTER'
    `);
    await queryRunner.query(`
      UPDATE "player"
      SET "core_specialty" = 'SPEEDSTER'
      WHERE "core_specialty" = 'SWEEPER_KEEPER'
    `);
    await queryRunner.query(`
      UPDATE "player"
      SET "core_specialty" = CASE
        WHEN COALESCE(("current_skills"->'physical'->>'pace')::numeric, 0) >
             COALESCE(("current_skills"->'technical'->>'passing')::numeric, 0)
        THEN 'SPEEDSTER'
        ELSE 'PLAYMAKER'
      END
      WHERE "core_specialty" = 'CROSSER'
    `);

    await queryRunner.query(`
      UPDATE "player"
      SET "specialty" = CASE "specialty"
        WHEN 'SAVING_MASTER' THEN 'WALL'
        WHEN 'SWEEPER_KEEPER' THEN 'SPEEDSTER'
        WHEN 'CROSSER' THEN
          CASE
            WHEN COALESCE(("current_skills"->'physical'->>'pace')::numeric, 0) >
                 COALESCE(("current_skills"->'technical'->>'passing')::numeric, 0)
            THEN 'SPEEDSTER'
            ELSE 'PLAYMAKER'
          END
        ELSE "specialty"
      END
      WHERE "specialty" IN ('SAVING_MASTER', 'SWEEPER_KEEPER', 'CROSSER')
    `);

    // 2. youth_player.core_specialty
    await queryRunner.query(`
      UPDATE "youth_player"
      SET "core_specialty" = 'WALL'
      WHERE "core_specialty" = 'SAVING_MASTER'
    `);
    await queryRunner.query(`
      UPDATE "youth_player"
      SET "core_specialty" = 'SPEEDSTER'
      WHERE "core_specialty" = 'SWEEPER_KEEPER'
    `);
    await queryRunner.query(`
      UPDATE "youth_player"
      SET "core_specialty" = CASE
        WHEN COALESCE(("current_skills"->'physical'->>'pace')::numeric, 0) >
             COALESCE(("current_skills"->'technical'->>'passing')::numeric, 0)
        THEN 'SPEEDSTER'
        ELSE 'PLAYMAKER'
      END
      WHERE "core_specialty" = 'CROSSER'
    `);

    // 3. scout_candidate.player_data JSONB
    await queryRunner.query(`
      UPDATE "scout_candidate"
      SET "player_data" = CASE
        WHEN ("player_data" ? 'abilities') AND jsonb_typeof("player_data"->'abilities') = 'array' THEN
          jsonb_set(
            jsonb_set(
              "player_data",
              '{coreSpecialty}',
              to_jsonb(
                (CASE "player_data"->>'coreSpecialty'
                  WHEN 'SAVING_MASTER' THEN 'WALL'
                  WHEN 'SWEEPER_KEEPER' THEN 'SPEEDSTER'
                  WHEN 'CROSSER' THEN
                    CASE
                      WHEN COALESCE(("player_data"->'currentSkills'->'physical'->>'pace')::numeric, 0) >
                           COALESCE(("player_data"->'currentSkills'->'technical'->>'passing')::numeric, 0)
                      THEN 'SPEEDSTER'
                      ELSE 'PLAYMAKER'
                    END
                  ELSE "player_data"->>'coreSpecialty'
                END)::text
              )
            ),
            '{abilities}',
            jsonb_build_array(
              (CASE "player_data"->>'coreSpecialty'
                WHEN 'SAVING_MASTER' THEN 'WALL'
                WHEN 'SWEEPER_KEEPER' THEN 'SPEEDSTER'
                WHEN 'CROSSER' THEN
                  CASE
                    WHEN COALESCE(("player_data"->'currentSkills'->'physical'->>'pace')::numeric, 0) >
                         COALESCE(("player_data"->'currentSkills'->'technical'->>'passing')::numeric, 0)
                    THEN 'SPEEDSTER'
                    ELSE 'PLAYMAKER'
                  END
                ELSE "player_data"->>'coreSpecialty'
              END)::text
            )
          )
        ELSE
          jsonb_set(
            "player_data",
            '{coreSpecialty}',
            to_jsonb(
              (CASE "player_data"->>'coreSpecialty'
                WHEN 'SAVING_MASTER' THEN 'WALL'
                WHEN 'SWEEPER_KEEPER' THEN 'SPEEDSTER'
                WHEN 'CROSSER' THEN
                  CASE
                    WHEN COALESCE(("player_data"->'currentSkills'->'physical'->>'pace')::numeric, 0) >
                         COALESCE(("player_data"->'currentSkills'->'technical'->>'passing')::numeric, 0)
                    THEN 'SPEEDSTER'
                    ELSE 'PLAYMAKER'
                  END
                ELSE "player_data"->>'coreSpecialty'
              END)::text
            )
          )
      END
      WHERE "player_data"->>'coreSpecialty' IN ('SAVING_MASTER', 'SWEEPER_KEEPER', 'CROSSER')
    `);

    // 4. transfer_market_sale.core_specialty + specialty
    await queryRunner.query(`
      UPDATE "transfer_market_sale"
      SET "core_specialty" = 'WALL'
      WHERE "core_specialty" = 'SAVING_MASTER'
    `);
    await queryRunner.query(`
      UPDATE "transfer_market_sale"
      SET "core_specialty" = 'SPEEDSTER'
      WHERE "core_specialty" = 'SWEEPER_KEEPER'
    `);
    await queryRunner.query(`
      UPDATE "transfer_market_sale"
      SET "core_specialty" = CASE
        WHEN COALESCE("pace", 0) > COALESCE("passing", 0)
        THEN 'SPEEDSTER'
        ELSE 'PLAYMAKER'
      END
      WHERE "core_specialty" = 'CROSSER'
    `);
    await queryRunner.query(`
      UPDATE "transfer_market_sale"
      SET "specialty" = CASE "specialty"
        WHEN 'SAVING_MASTER' THEN 'WALL'
        WHEN 'SWEEPER_KEEPER' THEN 'SPEEDSTER'
        WHEN 'CROSSER' THEN
          CASE
            WHEN COALESCE("pace", 0) > COALESCE("passing", 0)
            THEN 'SPEEDSTER'
            ELSE 'PLAYMAKER'
          END
        ELSE "specialty"
      END
      WHERE "specialty" IN ('SAVING_MASTER', 'SWEEPER_KEEPER', 'CROSSER')
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Merging SAVING_MASTER / SWEEPER_KEEPER / CROSSER into the universal
    // v3 codes (WALL / SPEEDSTER / PLAYMAKER) is a many-to-one mapping and
    // cannot be losslessly inverted without an archive column.
  }
}

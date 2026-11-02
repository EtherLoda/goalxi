import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Drop the three `match_team_stats` columns the engine never fills.
 *
 * `offsides`, `passes_completed` and `passes_attempted` have been
 * `NOT NULL DEFAULT 0` since the initial schema and nothing ever wrote a
 * non-zero value into them: the simulator has no offside rule and does not
 * count passes. They survived because two API responses projected the whole
 * entity, so callers could see the zeros and believe there was data behind
 * them — the league statistics page shipped a pass-accuracy column that
 * could only ever render a dash before it was removed.
 *
 * Dropping the columns makes the absence explicit at the only layer that
 * matters (the schema). The TypeORM entity loses the matching properties in
 * the same commit, so the API payload stops carrying them too.
 *
 * If the engine ever records passes or offsides, add the columns back with a
 * real writer — do not resurrect them as empty placeholders.
 */
export class DropUnfilledMatchTeamStatsColumns1788000000130
  implements MigrationInterface
{
  name = 'DropUnfilledMatchTeamStatsColumns1788000000130';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "match_team_stats"
        DROP COLUMN IF EXISTS "offsides",
        DROP COLUMN IF EXISTS "passes_completed",
        DROP COLUMN IF EXISTS "passes_attempted"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "match_team_stats"
        ADD COLUMN IF NOT EXISTS "offsides" integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "passes_completed" integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "passes_attempted" integer NOT NULL DEFAULT 0
    `);
  }
}

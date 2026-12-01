import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  calculatePlayerWageFromSkills,
  type PlayerSkills,
} from '@goalxi/database';

/**
 * Backfill `player.current_wage` using the canonical skill-based formula
 * (`calculatePlayerWageFromSkills`).
 *
 * Historically, `generateTeamSquad` stamped a random age-based placeholder
 * (`1500 + random(0..2499) + age * 80`) instead of invoking the wage formula,
 * leaving newly generated senior players with wages completely disconnected
 * from their skills/PWI until their first birthday recalculation.
 *
 * Idempotent: only updates active senior rows whose stored `current_wage`
 * differs from the skill-derived wage.
 */
export class BackfillPlayerWagesFromSkills1789880000000
  implements MigrationInterface
{
  name = 'BackfillPlayerWagesFromSkills1789880000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const rows: Array<{
      id: number;
      is_goalkeeper: boolean;
      current_wage: number;
      current_skills: Partial<PlayerSkills> | null;
    }> = await queryRunner.query(`
      SELECT "id", "is_goalkeeper", "current_wage", "current_skills"
      FROM "player"
      WHERE "deleted_at" IS NULL AND "is_youth" = false
    `);

    const idsToUpdate: number[] = [];
    const wagesToUpdate: number[] = [];

    for (const row of rows) {
      const expected = calculatePlayerWageFromSkills(
        row.current_skills,
        row.is_goalkeeper,
      );
      if (Number(row.current_wage) !== expected) {
        idsToUpdate.push(Number(row.id));
        wagesToUpdate.push(expected);
      }
    }

    const BATCH_SIZE = 1000;
    for (let i = 0; i < idsToUpdate.length; i += BATCH_SIZE) {
      const idBatch = idsToUpdate.slice(i, i + BATCH_SIZE);
      const wageBatch = wagesToUpdate.slice(i, i + BATCH_SIZE);
      await queryRunner.query(
        `
        UPDATE "player" AS p
        SET "current_wage" = v.wage
        FROM (
          SELECT * FROM UNNEST($1::int[], $2::int[])
        ) AS v(id, wage)
        WHERE p."id" = v.id
        `,
        [idBatch, wageBatch],
      );
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Irreversible data correction: previous wages were random placeholders.
  }
}

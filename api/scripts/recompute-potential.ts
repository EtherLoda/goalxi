import { calculatePotentialAbility, PlayerSkills } from '@goalxi/database';
import 'reflect-metadata';
import { AppDataSource } from '../src/database/data-source';

/**
 * Recompute `potential_ability` for every player / youth row with the
 * top-4 formula (docs/design/potential-level-plan.md, P3 / P7), and drop
 * the five-band `potentialTier` key from scout candidate JSONB.
 *
 * Development databases only: refuses to run when NODE_ENV=production.
 *
 *   pnpm --filter goalxi-api exec env-cmd ts-node -r tsconfig-paths/register scripts/recompute-potential.ts
 *   add --dry-run to only print what would change.
 */
const BATCH = 500;
const DRY_RUN = process.argv.includes('--dry-run');

interface Row {
  id: string | number;
  potential_skills: PlayerSkills | null;
  potential_ability: number;
  is_goalkeeper: boolean;
}

async function recomputeTable(table: 'player' | 'youth_player') {
  let offset = 0;
  let changed = 0;
  let total = 0;
  for (;;) {
    const rows: Row[] = await AppDataSource.query(
      `SELECT id, potential_skills, potential_ability, is_goalkeeper
         FROM ${table} ORDER BY id LIMIT $1 OFFSET $2`,
      [BATCH, offset],
    );
    if (rows.length === 0) break;
    total += rows.length;
    for (const row of rows) {
      const pa = calculatePotentialAbility(row.potential_skills, row.is_goalkeeper);
      if (pa === row.potential_ability) continue;
      changed += 1;
      if (!DRY_RUN) {
        await AppDataSource.query(
          `UPDATE ${table} SET potential_ability = $1 WHERE id = $2`,
          [pa, row.id],
        );
      }
    }
    offset += rows.length;
  }
  console.log(`  ${table}: ${changed} / ${total} rows ${DRY_RUN ? 'would change' : 'updated'}`);
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to run against production.');
    process.exit(1);
  }
  await AppDataSource.initialize();
  console.log(`Recomputing potential ability${DRY_RUN ? ' (dry run)' : ''}...`);
  try {
    await recomputeTable('player');
    await recomputeTable('youth_player');

    const [{ count }] = await AppDataSource.query(
      `SELECT count(*)::int AS count FROM scout_candidate WHERE player_data ? 'potentialTier'`,
    );
    if (!DRY_RUN) {
      await AppDataSource.query(
        `UPDATE scout_candidate SET player_data = player_data - 'potentialTier'
          WHERE player_data ? 'potentialTier'`,
      );
    }
    console.log(
      `  scout_candidate: ${count} rows ${DRY_RUN ? 'would drop' : 'dropped'} potentialTier ` +
        '(potentialLevel is filled on the next weekly refresh)',
    );
  } finally {
    await AppDataSource.destroy();
  }
  console.log('Done.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

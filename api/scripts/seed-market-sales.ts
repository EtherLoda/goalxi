import {
  buildMarketSale,
  currentGameDay,
  MARKET_SALE_FLAGS,
  PlayerEntity,
  TransferMarketSaleEntity,
} from '@goalxi/database';
import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { AppDataSource } from '../src/database/data-source';

/**
 * Development seed for transfer compare (transfer-compare-plan.md §9).
 *
 * Takes random existing senior players and writes N synthetic sales spread
 * over the last season, priced from potential level, top-4 skills and age
 * with log-normal noise and a gentle trend. Every row carries
 * MARKET_SALE_FLAGS.SEED; compare ignores seed rows in production and this
 * script refuses to run there.
 *
 *   pnpm --filter goalxi-api market:seed            (default 2000)
 *   pnpm --filter goalxi-api market:seed -- --count 500 --clear
 *
 * Seed rows have no real transfer_transaction, so the FK is satisfied with
 * one placeholder COMPLETED transaction per row; --clear removes both.
 */
const args = process.argv.slice(2);
const COUNT = Number(args[args.indexOf('--count') + 1]) || 2000;
const CLEAR = args.includes('--clear');

function gaussian(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function expectedPrice(top4Avg: number, potentialLevel: number, ageYears: number): number {
  const youthPremium = ageYears <= 22 ? 1 + (22 - ageYears) * 0.08 : 1;
  const agePenalty = ageYears >= 28 ? Math.pow(0.85, ageYears - 27) : 1;
  const ability = Math.pow(top4Avg / 10, 3) * 600_000;
  const upside = Math.pow(Math.max(0, potentialLevel - top4Avg) + 1, 1.4) * 80_000 * youthPremium;
  return Math.max(20_000, (ability + upside) * agePenalty);
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed market sales in production.');
    process.exit(1);
  }
  await AppDataSource.initialize();
  try {
    if (CLEAR) {
      const ids: Array<{ transfer_transaction_id: string }> = await AppDataSource.query(
        `DELETE FROM transfer_market_sale WHERE flags & $1 <> 0 RETURNING transfer_transaction_id`,
        [MARKET_SALE_FLAGS.SEED],
      );
      if (ids.length) {
        await AppDataSource.query(`DELETE FROM transfer_transaction WHERE id = ANY($1::uuid[])`, [
          ids.map((r) => r.transfer_transaction_id),
        ]);
      }
      console.log(`Cleared ${ids.length} seed sales.`);
    }

    const players = await AppDataSource.getRepository(PlayerEntity)
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.team', 'team')
      .where('p.isYouth = false')
      .andWhere('p.teamId IS NOT NULL')
      .orderBy('RANDOM()')
      .limit(Math.max(COUNT, 50))
      .getMany();
    const teams = [...new Map(players.filter((p) => p.team).map((p) => [p.team!.id, p.team!])).values()];
    if (players.length === 0 || teams.length < 2) {
      console.error('Need at least two teams with senior players. Run seed:run first.');
      process.exit(1);
    }

    const today = currentGameDay();
    const saleRepo = AppDataSource.getRepository(TransferMarketSaleEntity);
    let written = 0;
    for (let i = 0; i < COUNT; i++) {
      const player = players[i % players.length];
      const daysAgo = Math.floor(Math.random() * 77);
      const gameDay = today - daysAgo;
      const seller = player.team ?? teams[0];
      let buyer = teams[Math.floor(Math.random() * teams.length)];
      if (buyer.id === seller.id) buyer = teams.find((t) => t.id !== seller.id)!;

      const draft = buildMarketSale({
        transferTransactionId: randomUUID(),
        auction: { id: randomUUID(), startPrice: 0, bidHistory: [] },
        player,
        seller,
        buyer,
        price: 0,
        season: 1,
        gameDay,
        settledAt: new Date(Date.now() - daysAgo * 86_400_000),
      });
      const top4 =
        draft.topSkills.reduce((s, k) => s + Number((draft as unknown as Record<string, number>)[k] ?? 0), 0) /
        Math.max(1, draft.topSkills.length);
      const ageYears = Math.floor(draft.ageDays / 77);
      const trend = 1 + (77 - daysAgo) * 0.001; // ~+8% over the season
      const price = Math.round(
        (expectedPrice(top4, draft.potentialLevel, ageYears) * trend * Math.exp(0.25 * gaussian())) / 1000,
      ) * 1000;
      const bidders = 1 + Math.floor(Math.random() * 4);
      const startPrice = Math.round((price * (0.4 + Math.random() * 0.4)) / 1000) * 1000;

      await AppDataSource.query(
        `INSERT INTO transfer_transaction
           (id, auction_id, player_id, from_team_id, to_team_id, amount, type, status, settled_at, season)
         SELECT $1, a.id, $2, $3, $4, $5, 'AUCTION_COMPLETE', 'COMPLETED', $6, 1
           FROM auction a LIMIT 1`,
        [draft.transferTransactionId, player.id, seller.id, buyer.id, price, draft.settledAt],
      );
      const [{ exists }] = await AppDataSource.query(
        `SELECT EXISTS (SELECT 1 FROM transfer_transaction WHERE id = $1) AS exists`,
        [draft.transferTransactionId],
      );
      if (!exists) {
        console.error('Seed needs at least one auction row to hang placeholder transactions on.');
        process.exit(1);
      }

      const row = buildMarketSale({
        transferTransactionId: draft.transferTransactionId,
        auction: {
          id: draft.auctionId,
          startPrice,
          bidHistory: Array.from({ length: bidders * 2 }, (_, k) => ({ teamId: `t${k % bidders}` })),
        },
        player,
        seller,
        buyer,
        price,
        season: 1,
        gameDay,
        settledAt: draft.settledAt,
      });
      row.flags |= MARKET_SALE_FLAGS.SEED;
      await saleRepo.save(row);
      written += 1;
    }
    console.log(`Seeded ${written} market sales over the last 77 game days.`);
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

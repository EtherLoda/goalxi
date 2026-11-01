import { TransferTransactionStatus } from '@goalxi/database';
import { NewsService } from './news.service';

/**
 * The feed is deliberately dumb: it ships facts (ids, names, amount, how the
 * deal was done) and lets the web app write the sentence. These tests pin the
 * parts the copy depends on — the ids for the links, and the season filter —
 * because a missing id silently degrades a link into plain text.
 */
function buildService(transfers: any[], teams: any[] = [{ id: 't-1', name: 'Alpha' }]) {
  const transferTxRepo = {
    find: jest.fn().mockResolvedValue(transfers),
  };
  const teamRepo = {
    find: jest.fn().mockResolvedValue(teams),
  };
  const service = new NewsService(transferTxRepo as any, teamRepo as any);
  return { service, transferTxRepo, teamRepo };
}

function transfer(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tx-1',
    playerId: 42,
    amount: 420_000,
    season: 1,
    type: 'AUCTION_COMPLETE',
    status: TransferTransactionStatus.COMPLETED,
    settledAt: new Date('2026-10-30T10:00:00Z'),
    createdAt: new Date('2026-10-30T09:00:00Z'),
    player: { id: 42, name: 'Israel Allberry' },
    fromTeam: { id: 't-1', name: 'Alpha' },
    toTeam: { id: 't-2', name: 'Beta' },
    ...overrides,
  };
}

describe('NewsService.getLeagueNews', () => {
  it('ships the ids the web app needs to link a player and both clubs', async () => {
    const { service } = buildService([transfer()]);

    const { items } = await service.getLeagueNews('league-1', 1);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: 'TRANSFER',
      playerId: 42,
      playerName: 'Israel Allberry',
      amount: 420_000,
      transferKind: 'auction',
    });
    expect(items[0].fromTeam?.id).toBe('t-1');
    expect(items[0].toTeam?.id).toBe('t-2');
  });

  it('tells a buyout from an auction, since the copy says so', async () => {
    const { service } = buildService([transfer({ type: 'BUYOUT' })]);

    const { items } = await service.getLeagueNews('league-1', 1);

    expect(items[0].transferKind).toBe('buyout');
  });

  it('drops other seasons when one is asked for', async () => {
    const { service } = buildService([
      transfer({ id: 'this-year', season: 2 }),
      transfer({ id: 'last-year', season: 1 }),
    ]);

    const { items } = await service.getLeagueNews('league-1', 2);

    expect(items.map((i) => i.id)).toEqual(['this-year']);
  });

  it('keeps every season when no season is given', async () => {
    const { service } = buildService([
      transfer({ id: 'newer', season: 2, settledAt: new Date('2026-10-30T10:00:00Z') }),
      transfer({ id: 'older', season: 1, settledAt: new Date('2026-09-30T10:00:00Z') }),
    ]);

    const { items } = await service.getLeagueNews('league-1');

    expect(items.map((i) => i.id)).toEqual(['newer', 'older']);
  });

  it('returns nothing for a league with no teams instead of querying transfers', async () => {
    const { service, transferTxRepo } = buildService([], []);

    const result = await service.getLeagueNews('league-1', 1);

    expect(result).toEqual({ items: [], total: 0 });
    expect(transferTxRepo.find).not.toHaveBeenCalled();
  });

  it('honours the limit but still reports the full total', async () => {
    const { service } = buildService([
      transfer({ id: 'a', settledAt: new Date('2026-10-30T10:00:00Z') }),
      transfer({ id: 'b', settledAt: new Date('2026-10-29T10:00:00Z') }),
      transfer({ id: 'c', settledAt: new Date('2026-10-28T10:00:00Z') }),
    ]);

    const result = await service.getLeagueNews('league-1', 1, 2);

    expect(result.items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(result.total).toBe(3);
  });
});

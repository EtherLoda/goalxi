import { TransferTransactionStatus } from '@goalxi/database';
import { NewsService } from './news.service';

const NOW = new Date('2026-10-31T00:00:00Z');

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => {
  jest.useRealTimers();
});

/**
 * The feed is deliberately dumb: it ships facts (ids, names, amount, how the
 * deal was done) and lets the web app write the sentence. These tests pin the
 * parts the copy depends on — the ids for the links, and the season filter —
 * because a missing id silently degrades a link into plain text.
 */
function buildService(
  transfers: any[],
  teams: any[] = [{ id: 't-1', name: 'Alpha' }],
  seasonResults: any[] = [],
) {
  const transferTxRepo = {
    find: jest.fn().mockResolvedValue(transfers),
  };
  const teamRepo = {
    find: jest.fn().mockResolvedValue(teams),
  };
  const seasonResultRepo = {
    find: jest.fn().mockResolvedValue(seasonResults),
  };
  const service = new NewsService(
    transferTxRepo as any,
    teamRepo as any,
    seasonResultRepo as any,
  );
  return { service, transferTxRepo, teamRepo, seasonResultRepo };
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
      transfer({
        id: 'newer',
        season: 2,
        settledAt: new Date('2026-10-30T10:00:00Z'),
      }),
      transfer({
        id: 'older',
        season: 1,
        settledAt: new Date('2026-10-24T10:00:00Z'),
      }),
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

  it('drops items older than the 14-day TTL while keeping recent ones', async () => {
    const { service } = buildService([
      transfer({ id: 'fresh', settledAt: new Date('2026-10-18T00:00:00Z') }),
      transfer({ id: 'stale', settledAt: new Date('2026-10-16T00:00:00Z') }),
    ]);

    const { items, total } = await service.getLeagueNews('league-1');

    expect(items.map((i) => i.id)).toEqual(['fresh']);
    expect(total).toBe(1);
  });
});

describe('NewsService — new managers', () => {
  it('announces a manager arriving in the league, with the date they took charge', async () => {
    const { service } = buildService(
      [],
      [
        {
          id: 't-1',
          name: 'Alpha',
          userId: 'u-1',
          managerSince: new Date('2026-10-20T10:00:00Z'),
          user: { nickname: 'McGrady', username: 'mcg' },
        },
      ],
    );

    const { items } = await service.getLeagueNews('league-1', 1);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: 'NEW_MANAGER',
      managerId: 'u-1',
      managerName: 'McGrady',
    });
    expect(items[0].team?.id).toBe('t-1');
    expect(items[0].date).toEqual(new Date('2026-10-20T10:00:00Z'));
  });

  it('falls back to the username when no nickname is set', async () => {
    const { service } = buildService(
      [],
      [
        {
          id: 't-1',
          name: 'Alpha',
          userId: 'u-1',
          managerSince: new Date('2026-10-20T10:00:00Z'),
          user: { nickname: '   ', username: 'mcg' },
        },
      ],
    );

    const { items } = await service.getLeagueNews('league-1', 1);

    expect(items[0].managerName).toBe('mcg');
  });

  it('stays quiet about teams nobody manages', async () => {
    const { service } = buildService(
      [],
      [{ id: 't-1', name: 'Alpha', userId: null, managerSince: null }],
    );

    const { items } = await service.getLeagueNews('league-1', 1);

    expect(items).toHaveLength(0);
  });
});

describe('NewsService — promotions and relegations', () => {
  const archived = (overrides: Record<string, unknown> = {}) => ({
    id: 'sr-1',
    teamId: 't-1',
    leagueId: 'l-old',
    season: 1,
    promoted: true,
    relegated: false,
    createdAt: new Date('2026-10-20T10:00:00Z'),
    team: { id: 't-1', name: 'Alpha' },
    league: { id: 'l-old', name: 'China L3 · Group 1', tier: 3 },
    ...overrides,
  });

  it('says where a promoted club came from', async () => {
    const { service } = buildService([], undefined, [archived()]);

    // The archive row is the season the club played elsewhere (season 1); it
    // shows up in the arrival season's feed (season 2).
    const { items } = await service.getLeagueNews('league-1', 2);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: 'PROMOTION',
      fromLeagueName: 'China L3 · Group 1',
      fromLeagueTier: 3,
      season: 1,
    });
    expect(items[0].team?.id).toBe('t-1');
  });

  it('keeps the arrival out of the season the club played elsewhere', async () => {
    const { service } = buildService([], undefined, [archived()]);

    const { items } = await service.getLeagueNews('league-1', 1);

    expect(items).toHaveLength(0);
  });

  it('tells a relegation apart from a promotion', async () => {
    const { service } = buildService([], undefined, [
      archived({ promoted: false, relegated: true }),
    ]);

    const { items } = await service.getLeagueNews('league-1', 2);

    expect(items[0].type).toBe('RELEGATION');
  });

  it('ignores a row that belongs to this same league — the club never arrived', async () => {
    const { service } = buildService([], undefined, [
      archived({ leagueId: 'league-1' }),
    ]);

    // Feed season 2 so only the league check — not the season check — can
    // drop the row: the club "arrived" from this very league.
    const { items } = await service.getLeagueNews('league-1', 2);

    expect(items).toHaveLength(0);
  });

  it('keeps only the newest qualifying season per club', async () => {
    const { service } = buildService([], undefined, [
      archived({ id: 'new', season: 3 }),
      archived({ id: 'old', season: 1 }),
    ]);

    // No season filter: the unfiltered feed spans seasons, so the club must
    // still appear once — the newest archive row wins.
    const { items } = await service.getLeagueNews('league-1');

    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('promoted-new');
  });

  it('merges every kind into one feed, newest first', async () => {
    const { service } = buildService(
      [transfer({ settledAt: new Date('2026-10-30T10:00:00Z') })],
      [
        {
          id: 't-1',
          name: 'Alpha',
          userId: 'u-1',
          managerSince: new Date('2026-10-25T10:00:00Z'),
          user: { nickname: 'McGrady', username: 'mcg' },
        },
      ],
      [archived()],
    );

    const { items } = await service.getLeagueNews('league-1');

    expect(items.map((i) => i.type)).toEqual([
      'TRANSFER',
      'NEW_MANAGER',
      'PROMOTION',
    ]);
  });
});

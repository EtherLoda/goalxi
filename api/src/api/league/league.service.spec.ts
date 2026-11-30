import { GameStateService } from '@/api/game/game-state.service';
import { Uuid } from '@/common/types/common.type';
import {
  ArchivedSeasonResultEntity,
  LeagueEntity,
  LeagueStandingEntity,
  SeasonResultEntity,
} from '@goalxi/database';
import { LeagueService } from './league.service';

/**
 * The season clock is a stub here: every test in this file either passes an
 * explicit season or asserts against season 1, which is what the stub
 * returns.
 */
const GAME_STATE_STUB = {
  getCurrentSeasonWeek: () => ({
    season: 1,
    week: 1,
    seasonLengthWeeks: 11,
    regularSeasonWeeks: 10,
  }),
} as unknown as GameStateService;

describe('LeagueService.getPastSeasons (regression for #20)', () => {
  let service: LeagueService;

  // The service uses static `Entity.find` calls so we monkey-patch
  // the repos rather than going through the DI container. Easier,
  // and matches how other services in this repo are tested.
  const repos: {
    league: jest.Mock;
    season: jest.Mock;
    archived: jest.Mock;
  } = {
    league: jest.fn(),
    season: jest.fn(),
    archived: jest.fn(),
  };

  beforeAll(() => {
    // DataSource stub 鈥?this block only exercises the standings sort.
    service = new LeagueService(
      { query: jest.fn().mockResolvedValue([]) } as any,
      GAME_STATE_STUB,
    );
    jest
      .spyOn(LeagueEntity, 'findOne')
      .mockImplementation((opts: any) => repos.league(opts));
    jest
      .spyOn(SeasonResultEntity, 'find')
      .mockImplementation((opts: any) => repos.season(opts));
    jest
      .spyOn(ArchivedSeasonResultEntity, 'find')
      .mockImplementation((opts: any) => repos.archived(opts));
  });

  afterEach(() => {
    repos.league.mockReset();
    repos.season.mockReset();
    repos.archived.mockReset();
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  it('returns the union of current and archived seasons, sorted descending, deduplicated', async () => {
    repos.season.mockResolvedValueOnce([{ season: 1 }, { season: 2 }]);
    repos.archived.mockResolvedValueOnce([
      { season: 2 },
      { season: 3 },
      { season: 4 },
    ]);

    const out = await service.getPastSeasons(
      '11111111-1111-1111-1111-111111111111' as Uuid,
    );

    expect(out).toEqual([
      { season: 4 },
      { season: 3 },
      { season: 2 },
      { season: 1 },
    ]);
    // Both queries ran with the same leagueId filter.
    expect(repos.season).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          leagueId: '11111111-1111-1111-1111-111111111111',
        }),
        select: ['season'],
      }),
    );
    expect(repos.archived).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          leagueId: '11111111-1111-1111-1111-111111111111',
        }),
        select: ['season'],
      }),
    );
  });

  it('returns an empty array when the league has no seasons yet', async () => {
    repos.season.mockResolvedValueOnce([]);
    repos.archived.mockResolvedValueOnce([]);

    const out = await service.getPastSeasons(
      '22222222-2222-2222-2222-222222222222' as Uuid,
    );
    expect(out).toEqual([]);
  });

  it('resolves a slug-style name to a UUID before querying', async () => {
    // "premier-league" -> "Premier League" lookup -> resolved UUID.
    repos.league.mockResolvedValueOnce({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Premier League',
    } as any);
    repos.season.mockResolvedValueOnce([{ season: 1 }]);
    repos.archived.mockResolvedValueOnce([]);

    const out = await service.getPastSeasons('premier-league' as Uuid);

    expect(out).toEqual([{ season: 1 }]);
    expect(repos.league).toHaveBeenCalledWith(
      expect.objectContaining({ where: { name: 'Premier League' } }),
    );
    expect(repos.season).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { leagueId: '11111111-1111-1111-1111-111111111111' },
      }),
    );
  });

  it('throws NotFound when the slug does not match any league', async () => {
    repos.league.mockResolvedValueOnce(null);

    await expect(
      service.getPastSeasons('nope-not-a-league' as Uuid),
    ).rejects.toThrow(/League "nope-not-a-league" not found/);
  });
});

/**
 * Regression spec for the SQL sort fix in getStandings.
 *
 * Before: the SQL was `ORDER BY points DESC, goalsFor DESC` and the
 * service did an in-memory re-sort by points, GD, GF. That double
 * work (DB sort + memory sort + position renumber) was a waste of an
 * RTT on every standings page load. After: the SQL is
 * `ORDER BY points DESC, (goalsFor - goalsAgainst) DESC, goalsFor DESC`
 * and the service only renumbers positions from the (now-sorted)
 * result index.
 *
 * The QueryBuilder chain itself is mocked: we only assert that
 * (a) the orderBy / addOrderBy calls were made in the right order
 * with the right arguments, and (b) the response positions reflect
 * the DB sort (i.e. 1..N from result order, not 0s).
 */
describe('LeagueService.getStandings (SQL sort regression)', () => {
  let service: LeagueService;
  let qbChain: {
    leftJoinAndSelect: jest.Mock;
    where: jest.Mock;
    andWhere: jest.Mock;
    orderBy: jest.Mock;
    addOrderBy: jest.Mock;
    getMany: jest.Mock;
  };
  let rawQuery: jest.Mock;

  beforeEach(() => {
    // `loadRecentForm` is raw SQL now, so the service needs a DataSource.
    // A bare object with a `query` jest.fn is enough: the assertions
    // below read the SQL string handed to it.
    rawQuery = jest.fn().mockResolvedValue([]);
    service = new LeagueService({ query: rawQuery } as any, GAME_STATE_STUB);
    qbChain = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };
    jest
      .spyOn(LeagueStandingEntity, 'createQueryBuilder')
      .mockReturnValue(qbChain as any);

    // The recent-form strip used to be `MatchEntity.find(...)` over the
    // WHOLE season, filtered per team in Node. It is now one window-
    // function query (`loadRecentForm`), issued as raw SQL through the
    // DataSource 鈥?see the note on that method for why it cannot be a
    // QueryBuilder.
    // resolveLeagueId hits LeagueEntity.findOne for slug inputs
    // (the test calls getStandings with 'some-league', not a UUID)
    // and runs BEFORE the QueryBuilder mock, so we need this spy
    // active in every test of this block. Return a real-shaped
    // league so the slug resolves to a UUID and the QueryBuilder
    // chain gets reached.
    jest.spyOn(LeagueEntity, 'findOne').mockResolvedValue({
      id: '00000000-0000-0000-0000-000000000099',
    } as any);
  });

  // No local afterEach: the outer afterAll (line 46-48) handles
  // jest.restoreAllMocks() at the end of the file. A local
  // afterEach here would wipe the getPastSeasons block\'s
  // beforeAll mocks between tests, which breaks slug
  // resolution (resolveLeagueId -> LeagueEntity.findOne) for
  // every test after the first one in this block.

  it('builds the SQL with the canonical deterministic sort key', async () => {
    await service.getStandings('some-league' as Uuid, 1);

    // Points first, then the computed goal-difference expression, then
    // goalsFor, then the deterministic tie-breaks. Any future contributor
    // reordering or truncating these changes ranking semantics for
    // tied teams, so we pin the full chain here.
    //
    // Keys 4-6 exist because the previous three-key sort left a total tie
    // to Postgres heap order 鈥?and promotion, relegation, playoff
    // qualification and prize money all select by exact `position === N`,
    // so that tie silently decided who was promoted and who was paid.
    expect(qbChain.orderBy).toHaveBeenCalledWith('s.points', 'DESC');
    expect(qbChain.addOrderBy).toHaveBeenCalledTimes(5);
    expect(qbChain.addOrderBy).toHaveBeenNthCalledWith(
      1,
      's.goalsFor - s.goalsAgainst',
      'DESC',
    );
    expect(qbChain.addOrderBy).toHaveBeenNthCalledWith(2, 's.goalsFor', 'DESC');
    expect(qbChain.addOrderBy).toHaveBeenNthCalledWith(3, 's.wins', 'DESC');
    expect(qbChain.addOrderBy).toHaveBeenNthCalledWith(
      4,
      's.goalsAgainst',
      'ASC',
    );
    expect(qbChain.addOrderBy).toHaveBeenNthCalledWith(5, 's.teamId', 'ASC');
  });

  it('renumbers positions 1..N from the DB-sorted result order (no in-memory sort)', async () => {
    // Return rows in the order the SQL would have produced:
    //   team-A: 9 pts, GD +5, GF 10
    //   team-B: 9 pts, GD +3, GF  8  (same points, lower GD)
    //   team-C: 6 pts, GD +1, GF  5
    // Pre-fix the service would have re-sorted these in JS and
    // re-numbered positions; post-fix the SQL returns them already
    // in rank order and we just stamp 1..3.
    qbChain.getMany.mockResolvedValueOnce([
      {
        teamId: 'team-A',
        team: { name: 'A' } as any,
        points: 9,
        wins: 3,
        draws: 0,
        losses: 0,
        goalsFor: 10,
        goalsAgainst: 5,
        position: 999, // garbage from DB; service must renumber
      },
      {
        teamId: 'team-B',
        team: { name: 'B' } as any,
        points: 9,
        wins: 3,
        draws: 0,
        losses: 0,
        goalsFor: 8,
        goalsAgainst: 5,
        position: 999,
      },
      {
        teamId: 'team-C',
        team: { name: 'C' } as any,
        points: 6,
        wins: 2,
        draws: 0,
        losses: 1,
        goalsFor: 5,
        goalsAgainst: 4,
        position: 999,
      },
    ] as any);

    const out = await service.getStandings('some-league' as Uuid, 1);

    expect(out.map((r) => r.teamName)).toEqual(['A', 'B', 'C']);
    expect(out.map((r) => r.position)).toEqual([1, 2, 3]);
    // GD is computed for the DTO from the (goalsFor - goalsAgainst)
    // fields the entity actually has, since the entity column
    // isn\'t maintained by the update path.
    expect(out.map((r) => r.goalDifference)).toEqual([5, 3, 1]);
  });

  it('preserves the GD tiebreak via the SQL expression, not in-memory', async () => {
    // Two teams with identical points and goalsFor, differing only
    // in goalsAgainst. Pre-fix the memory sort would have
    // disambiguated them; post-fix the SQL\'s `goalsFor - goalsAgainst`
    // expression does. This test pins that the renumbering walks
    // the rows in the order the QueryBuilder returns them (i.e. we
    // trust the SQL sort, we don\'t re-sort).
    qbChain.getMany.mockResolvedValueOnce([
      {
        teamId: 'high-gd',
        team: { name: 'HighGD' } as any,
        points: 6,
        wins: 2,
        draws: 0,
        losses: 1,
        goalsFor: 5,
        goalsAgainst: 1,
        position: 999,
      },
      {
        teamId: 'low-gd',
        team: { name: 'LowGD' } as any,
        points: 6,
        wins: 2,
        draws: 0,
        losses: 1,
        goalsFor: 5,
        goalsAgainst: 4,
        position: 999,
      },
    ] as any);

    const out = await service.getStandings('some-league' as Uuid, 1);

    expect(out.map((r) => r.teamName)).toEqual(['HighGD', 'LowGD']);
    expect(out[0].position).toBe(1);
    expect(out[1].position).toBe(2);
  });

  it('REGRESSION: builds the recent form with ONE window-function query, not a full-season load', async () => {
    // The old code did `MatchEntity.find({ where: { leagueId, season,
    // status: 'completed' }, relations: ['homeTeam','awayTeam'],
    // order: { completedAt: 'DESC' } })` 鈥?the WHOLE season (240 matches
    // + 480 joined team rows) 鈥?then `.filter(...)` over that array once
    // per standing. That's O(teams x matches) = 3,840 comparisons per
    // request on a `@Public()` endpoint, and no `match` index covered
    // the predicate, so it was a seq scan + sort on every page view.
    //
    // Now `loadRecentForm` issues one query that expands each match into
    // a row per participant, ranks with ROW_NUMBER() PARTITION BY team,
    // and keeps the top 5. These assertions pin that shape so a
    // regression back to a full-season load is caught.
    await service.getStandings('some-league' as Uuid, 1);

    // A single FROM subquery, not the entity table.
    expect(rawQuery).toHaveBeenCalledTimes(1);
    const sql = rawQuery.mock.calls[0][0] as string;

    // Window function, partitioned per team (across BOTH halves) and
    // ordered most-recent-first.
    expect(sql).toContain('ROW_NUMBER() OVER');
    expect(sql).toMatch(
      /PARTITION BY p\.team_id\s+ORDER BY p\.completed_at DESC NULLS LAST, p\.match_id DESC/,
    );
    // REGRESSION: the ranking happens AFTER the union. Partitioning inside
    // each arm ranked home matches apart from away matches, so `rn <= 5`
    // kept five home AND five away games — ten rows per team, and the strip
    // then sliced off the newest ones.
    expect(sql).not.toMatch(/PARTITION BY m\.home_team_id/);
    expect(sql).not.toMatch(/PARTITION BY m\.away_team_id/);
    expect(sql).toContain('WITH per_team AS');
    expect(sql).toContain('ranked AS');
    // Bounded to the top N per team, and N is a bound parameter.
    expect(sql).toContain('WHERE p.rn <= $3');
    expect(rawQuery.mock.calls[0][1]).toEqual([
      '00000000-0000-0000-0000-000000000099',
      1,
      5,
    ]);
    // Scoped to this league + season + completed only.
    expect(sql).toContain('m.league_id = $1');
    expect(sql).toContain('m.season = $2');
    expect(sql).toContain("m.status = 'completed'");
    // Opponent names come from the join rather than a relation load.
    expect(sql).toContain('ht.name AS home_team_name');
    expect(sql).toContain('at.name AS away_team_name');
    // REGRESSION: the SQL must reach Postgres verbatim. `.from(<string>)`
    // on a QueryBuilder does NOT take a subquery 鈥?TypeORM emits its own
    // main FROM and quotes the string as a table name, which 500s the
    // endpoint. Asserting we go through `query()` is what pins that.
    expect(rawQuery).toHaveBeenCalled();
  });

  it('REGRESSION: groups the recent-form rows per team and keeps them newest-first', async () => {
    // The outer SELECT has no ORDER BY of its own, so `loadRecentForm`
    // re-sorts each team's slice 鈥?the DTO's `recentMatches[0]` is
    // "last match" and must not depend on Postgres row order.
    rawQuery.mockResolvedValueOnce([
      row('team-A', '2026-03-01T00:00:00Z'),
      row('team-A', '2026-04-01T00:00:00Z'),
      row('team-A', '2026-02-01T00:00:00Z'),
      row('team-B', '2026-04-02T00:00:00Z'),
    ]);

    qbChain.getMany.mockResolvedValueOnce([
      {
        teamId: 'team-A',
        team: { name: 'A' } as any,
        points: 3,
        wins: 1,
        draws: 0,
        losses: 0,
        goalsFor: 2,
        goalsAgainst: 0,
        position: 1,
      },
      {
        teamId: 'team-B',
        team: { name: 'B' } as any,
        points: 0,
        wins: 0,
        draws: 0,
        losses: 1,
        goalsFor: 0,
        goalsAgainst: 2,
        position: 2,
      },
    ]);

    const out = await service.getStandings('some-league' as Uuid, 1);

    const teamA = out.find((r) => r.teamId === 'team-A')!;
    expect(teamA.recentMatches).toHaveLength(3);
    expect((teamA.recentMatches as any[]).map((m) => m.scheduledAt)).toEqual([
      '2026-04-01T00:00:00Z',
      '2026-03-01T00:00:00Z',
      '2026-02-01T00:00:00Z',
    ]);

    // A team with no rows at all gets an empty array, not undefined 鈥?    // the DTO declares `recentMatches` as a list, and `undefined` would
    // break any FE that maps over it.
    const teamB = out.find((r) => r.teamId === 'team-B')!;
    expect(teamB.recentMatches).toHaveLength(1);
    expect((teamB.recentMatches as any[])[0].scheduledAt).toBe(
      '2026-04-02T00:00:00Z',
    );

    // And a standing whose teamId never appears in the result set.
    qbChain.getMany.mockResolvedValueOnce([
      {
        teamId: 'team-Z',
        team: { name: 'Z' } as any,
        points: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        position: 1,
      },
    ]);
    const out2 = await service.getStandings('some-league' as Uuid, 1);
    expect(out2[0].recentMatches).toEqual([]);
  });
});

/** One raw recent-form row as the SQL aliases it. */
function row(teamId: string, completedAtIso: string) {
  return {
    teamId,
    homeTeamId: teamId,
    awayTeamId: 'other',
    homeScore: 1,
    awayScore: 0,
    homeTeamName: 'Home',
    awayTeamName: 'Away',
    completedAtIso,
    scheduledAtIso: completedAtIso,
  };
}

describe('LeagueService.getContext (pyramid navigation)', () => {
  interface LeagueRow {
    id: string;
    name: string;
    tier: number;
    tierDivision: number;
    parentLeagueId?: string | null;
  }

  /**
   * Fixture ids must be UUID-SHAPED: `resolveLeagueId` treats anything
   * else as a slug and looks it up by name, so a readable id like "L2-2"
   * would never reach the graph walk these tests are about.
   */
  const uuid = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

  const L1 = uuid(1);
  // tier 2 division d -> id
  const L2 = (d: number) => uuid(10 + d);
  // tier 3 division d -> id
  const L3 = (d: number) => uuid(20 + d);

  // A miniature pyramid: one league at tier 1, four at tier 2, four at
  // tier 3 hanging off each tier-2 division. Only the fields the service
  // reads are populated 鈥?the point is the graph walk, not hydration.
  const TIER_1: LeagueRow = {
    id: L1,
    name: 'League 1.1',
    tier: 1,
    tierDivision: 1,
  };
  const TIER_2: LeagueRow[] = [1, 2, 3, 4].map((division) => ({
    id: L2(division),
    name: `League 2.${division}`,
    tier: 2,
    tierDivision: division,
    parentLeagueId: L1,
  }));
  const TIER_3: LeagueRow[] = [1, 2, 3, 4].map((division) => ({
    id: L3(division),
    name: `League 3.${division}`,
    tier: 3,
    tierDivision: division,
    parentLeagueId: L2(division),
  }));

  const pyramid = [TIER_1, ...TIER_2, ...TIER_3];
  let service: LeagueService;

  beforeAll(() => {
    service = new LeagueService(
      { query: jest.fn().mockResolvedValue([]) } as any,
      GAME_STATE_STUB,
    );

    jest
      .spyOn(LeagueEntity, 'find')
      .mockImplementation(
        (opts: any) =>
          Promise.resolve(
            pyramid.filter((row) => row.tier === opts.where.tier),
          ) as any,
      );

    jest.spyOn(LeagueEntity, 'findOne').mockImplementation((opts: any) => {
      const where = opts?.where ?? {};
      let hit: LeagueRow | undefined;
      if (where.id) {
        hit = pyramid.find((row) => row.id === where.id);
      } else if (where.parentLeagueId) {
        hit = pyramid.find(
          (row) => row.parentLeagueId === where.parentLeagueId,
        );
      } else if (typeof where.tier === 'number') {
        hit = pyramid.find((row) => row.tier === where.tier);
      }
      return Promise.resolve(hit as any);
    });

    jest.spyOn(LeagueEntity, 'createQueryBuilder').mockReturnValue({
      select: () => ({
        getRawOne: () => Promise.resolve({ maxTier: '3' }),
      }),
    } as any);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  it('steps sideways to the adjacent divisions of the same tier', async () => {
    const context = await service.getContext(L2(2) as Uuid);

    expect(context.prev?.id).toBe(L2(1));
    expect(context.next?.id).toBe(L2(3));
    expect(context.divisionsInTier).toBe(4);
    expect(context.tierCount).toBe(3);
  });

  it('has no previous division at the top of the tier', async () => {
    const context = await service.getContext(L2(1) as Uuid);

    expect(context.prev).toBeNull();
    expect(context.next?.id).toBe(L2(2));
  });

  it('has no next division at the bottom of the tier', async () => {
    const context = await service.getContext(L2(4) as Uuid);

    expect(context.next).toBeNull();
    expect(context.prev?.id).toBe(L2(3));
  });

  it('walks up to the parent league and down to the first child', async () => {
    const context = await service.getContext(L2(2) as Uuid);

    expect(context.up?.id).toBe(L1);
    expect(context.down?.id).toBe(L3(2));
  });

  it('has no way up from the top flight', async () => {
    const context = await service.getContext(L1 as Uuid);

    expect(context.up).toBeNull();
    expect(context.down?.id).toBe(L2(1));
  });

  it('has no way down from the bottom tier', async () => {
    const context = await service.getContext(L3(3) as Uuid);

    expect(context.down).toBeNull();
    expect(context.up?.id).toBe(L2(3));
  });

  it('throws NotFound for a slug that matches no league', async () => {
    await expect(service.getContext('no-such-league' as Uuid)).rejects.toThrow(
      /not found/i,
    );
  });
});

/**
 * `getTeamStatus` reads four tables. Every query is raw SQL through the
 * DataSource, so the stub dispatches on a marker in the SQL text instead of
 * relying on call order — reordering the Promise.all array must not silently
 * hand the red-card rows to the injury counter.
 */
describe('LeagueService.getTeamStatus (squad condition board)', () => {
  const LEAGUE = '00000000-0000-4000-8000-000000000001';
  const TEAM_A = '00000000-0000-4000-8000-0000000000a1';
  const TEAM_B = '00000000-0000-4000-8000-0000000000b1';

  function build(data: {
    ranked?: { teamId: string; teamName: string }[];
    /** Season the game clock reports. Defaults to 1. */
    clockSeason?: number;
    redCards?: { teamId: string; count: number }[];
    injured?: { teamId: string; count: number }[];
    listed?: { teamId: string; count: number }[];
    transfers?: { teamId: string; joined: number; left: number }[];
  }) {
    const calls: { sql: string; params: unknown[] }[] = [];
    const query = jest.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('FROM league_standing s')) {
        return data.ranked ?? [];
      }
      if (sql.includes("type_name = 'red_card'")) {
        return data.redCards ?? [];
      }
      if (sql.includes('current_injury_value > 0')) {
        return data.injured ?? [];
      }
      if (sql.includes('FROM auction a')) {
        return data.listed ?? [];
      }
      if (sql.includes('transfer_transaction')) {
        return data.transfers ?? [];
      }
      return [];
    });
    return {
      service: new LeagueService(
        { query } as never,
        // The season clock is the only source of "which season is it" now.
        //  lets a test move it without touching the SQL stubs.
        {
          getCurrentSeasonWeek: () => ({
            season: data.clockSeason ?? 1,
            week: 1,
            seasonLengthWeeks: 11,
            regularSeasonWeeks: 10,
          }),
        } as never,
      ),
      calls,
    };
  }

  it('merges the four counters onto the standings order', async () => {
    const { service } = build({
      ranked: [
        { teamId: TEAM_A, teamName: 'Alpha' },
        { teamId: TEAM_B, teamName: 'Beta' },
      ],
      redCards: [{ teamId: TEAM_A, count: 3 }],
      injured: [{ teamId: TEAM_B, count: 2 }],
      listed: [{ teamId: TEAM_A, count: 1 }],
      transfers: [{ teamId: TEAM_B, joined: 4, left: 1 }],
    });

    const result = await service.getTeamStatus(LEAGUE as Uuid, 1);

    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      teamId: TEAM_A,
      teamName: 'Alpha',
      position: 1,
      redCards: 3,
      injured: 0,
      listed: 1,
      joined: 0,
      left: 0,
    });
    expect(result.items[1]).toMatchObject({
      teamId: TEAM_B,
      position: 2,
      redCards: 0,
      injured: 2,
      listed: 0,
      joined: 4,
      left: 1,
    });
  });

  it('reports zero rather than undefined for clubs with no activity', async () => {
    // A club with nothing to report must still print five numbers: an
    // `undefined` here renders as blank cells in the table.
    const { service } = build({
      ranked: [{ teamId: TEAM_A, teamName: 'Alpha' }],
    });

    const result = await service.getTeamStatus(LEAGUE as Uuid, 1);

    expect(result.items[0]).toMatchObject({
      redCards: 0,
      injured: 0,
      listed: 0,
      joined: 0,
      left: 0,
    });
  });

  it('defaults to the season the game clock reports', async () => {
    // Season used to be read back from , which
    // lags the world by a whole season when the new fixtures are generated
    // before the standings board is written. The clock is the one source
    // that cannot lag, so the default now comes from it.
    const { service, calls } = build({
      clockSeason: 7,
      ranked: [{ teamId: TEAM_A, teamName: 'Alpha' }],
    });

    const result = await service.getTeamStatus(LEAGUE as Uuid);

    expect(result.season).toBe(7);
    const standingsCall = calls.find((c) =>
      c.sql.includes('FROM league_standing s'),
    );
    expect(standingsCall?.params).toEqual([LEAGUE, 7]);
    // The league no longer asks its own tables what season it is.
    expect(calls.some((c) => c.sql.includes('MAX(season)'))).toBe(false);
  });

  it('honours an explicit season without consulting the clock', async () => {
    const { service, calls } = build({
      ranked: [{ teamId: TEAM_A, teamName: 'Alpha' }],
    });

    await service.getTeamStatus(LEAGUE as Uuid, 3);

    const standingsCall = calls.find((c) =>
      c.sql.includes('FROM league_standing s'),
    );
    expect(standingsCall?.params).toEqual([LEAGUE, 3]);
    expect(calls.some((c) => c.sql.includes('MAX(season)'))).toBe(false);
  });

  it('returns an empty board when the league has no standings yet', async () => {
    const { service, calls } = build({ ranked: [] });

    const result = await service.getTeamStatus(LEAGUE as Uuid, 1);

    expect(result.items).toEqual([]);
    // The four counter queries must not fire at all — they take the team-id
    // array as a parameter, and an empty array would be a wasted round trip.
    expect(calls.some((c) => c.sql.includes('type_name'))).toBe(false);
  });

  it('scopes the arrival/departure counters to the 7-day transfer window', async () => {
    const { service, calls } = build({
      ranked: [{ teamId: TEAM_A, teamName: 'Alpha' }],
    });

    const result = await service.getTeamStatus(LEAGUE as Uuid, 1);

    const transferCall = calls.find((c) =>
      c.sql.includes('transfer_transaction'),
    );
    // The window is shipped in the DTO so the UI can label the column with
    // the same number the query used.
    expect(result.transferWindowDays).toBe(7);
    expect(transferCall?.params).toEqual([[TEAM_A], 7]);
    expect(transferCall?.sql).toContain("status = 'COMPLETED'");
    expect(transferCall?.sql).toContain('COALESCE(settled_at, created_at)');
  });

  it('scopes red cards, injuries, and listings to current squad state', async () => {
    const { service, calls } = build({
      ranked: [{ teamId: TEAM_A, teamName: 'Alpha' }],
    });

    await service.getTeamStatus(LEAGUE as Uuid, 2);

    const redCall = calls.find((c) => c.sql.includes("type_name = 'red_card'"));
    expect(redCall?.params).toEqual([LEAGUE, 2, [TEAM_A]]);
    expect(redCall?.sql).toContain('WITH latest_match AS');
    expect(redCall?.sql).toContain("m.status = 'completed'");
    expect(redCall?.sql).toContain("m.type = 'league'");
    expect(redCall?.sql).toContain('m.is_youth = false');
    expect(redCall?.sql).toContain('p.is_youth = false');

    const injuredCall = calls.find((c) =>
      c.sql.includes('current_injury_value > 0'),
    );
    expect(injuredCall?.params).toEqual([[TEAM_A]]);
    expect(injuredCall?.sql).toContain('p.is_youth = false');

    const listedCall = calls.find((c) => c.sql.includes('FROM auction a'));
    expect(listedCall?.params).toEqual([[TEAM_A]]);
    expect(listedCall?.sql).toContain("a.status = 'ACTIVE'");
    expect(listedCall?.sql).toContain('a.expires_at > now()');
    expect(listedCall?.sql).toContain('p.is_youth = false');
  });
});

describe('LeagueService.getLeagueBoard (full board for the see-all page)', () => {
  const LEAGUE = '00000000-0000-4000-8000-00000000000b';
  const PLAYER = 100000001;
  const TEAM = '00000000-0000-4000-8000-0000000000c1';

  function build(data: {
    entries?: { playerId: number; name: string; value: number }[];
    cardEntries?: { playerId: number; name: string; yellow: number; red: number }[];
    total?: number;
    seasons?: number[];
    clockSeason?: number;
  }) {
    const calls: { sql: string; params: unknown[] }[] = [];
    const query = jest.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('DISTINCT season')) {
        return (data.seasons ?? []).map((season) => ({ season }));
      }
      if (sql.includes('COUNT(*)')) {
        return [{ total: data.total ?? 0 }];
      }
      if (sql.includes('yellow_cards::int')) {
        return (data.cardEntries ?? []).map((row) => ({
          ...row,
          position: null,
          teamId: null,
          teamName: null,
        }));
      }
      if (sql.includes('FROM player_competition_stats')) {
        return (data.entries ?? []).map((row) => ({
          ...row,
          position: null,
          teamId: TEAM,
          teamName: 'Alpha',
          appearances: 11,
        }));
      }
      return [];
    });

    return {
      service: new LeagueService(
        { query } as never,
        {
          getCurrentSeasonWeek: () => ({
            season: data.clockSeason ?? 1,
            week: 1,
            seasonLengthWeeks: 11,
            regularSeasonWeeks: 10,
          }),
        } as never,
      ),
      calls,
    };
  }

  it('asks for the limit it was given and reports the board it was asked for', async () => {
    const { service, calls } = build({
      entries: [{ playerId: PLAYER, name: 'Kai Chen', value: 8 }],
      total: 66,
    });

    const board = await service.getLeagueBoard(LEAGUE as Uuid, 'goals', 1, 5);

    expect(board.metric).toBe('goals');
    expect(board.total).toBe(66);
    expect(board.entries).toHaveLength(1);

    const listCall = calls.find((c) => c.sql.includes('LIMIT $3'));
    expect(listCall?.params).toEqual([LEAGUE, 1, 5]);
  });

  it('clamps the limit so a page cannot ask for the whole table', async () => {
    const { service, calls } = build({ entries: [], total: 0 });

    await service.getLeagueBoard(LEAGUE as Uuid, 'assists', 1, 999_999);

    const listCall = calls.find((c) => c.sql.includes('LIMIT $3'));
    // 100 is the ceiling: a division holds a few hundred players at most, and
    // an unbounded LIMIT turns a public route into a table dump.
    expect(listCall?.params).toEqual([LEAGUE, 1, 100]);
  });

  it('puts card rows in their own array rather than in the ranking one', async () => {
    const { service } = build({
      cardEntries: [{ playerId: PLAYER, name: 'Kai Liu', yellow: 3, red: 2 }],
      total: 142,
    });

    const board = await service.getLeagueBoard(LEAGUE as Uuid, 'cards', 1, 10);

    expect(board.entries).toEqual([]);
    expect(board.cardEntries).toHaveLength(1);
    expect(board.cardEntries[0]).toMatchObject({ yellow: 3, red: 2 });
  });

  it('reads the tackles column for the tackles board', async () => {
    const { service, calls } = build({
      entries: [{ playerId: PLAYER, name: 'Wei Deng', value: 12 }],
      total: 58,
    });

    const board = await service.getLeagueBoard(LEAGUE as Uuid, 'tackles', 1, 10);

    expect(board.metric).toBe('tackles');
    expect(board.total).toBe(58);
    const listCall = calls.find((c) => c.sql.includes('LIMIT $3'));
    // The column comes from a closed union, so the ranking really is tackles
    // and not a quiet fallback to goals.
    expect(listCall?.sql).toContain('s.tackles > 0');
    expect(listCall?.sql).toContain('ORDER BY s.tackles DESC');
  });

  it('falls back to the game clock when no season is given', async () => {
    const { service, calls } = build({ entries: [], total: 0, clockSeason: 3 });

    const board = await service.getLeagueBoard(LEAGUE as Uuid, 'saves');

    expect(board.season).toBe(3);
    const listCall = calls.find((c) => c.sql.includes('LIMIT $3'));
    expect(listCall?.params).toEqual([LEAGUE, 3, 100]);
  });
});

describe('LeagueService.getOverview & getFixtures (lightweight league feeds)', () => {
  const LEAGUE = '00000000-0000-4000-8000-0000000000aa' as Uuid;
  const HOME = '00000000-0000-4000-8000-0000000000b1';
  const AWAY = '00000000-0000-4000-8000-0000000000b2';

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the live round in lastMatchday with revealed scores and the following round in nextMatchday', async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const tenMinAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    const query = jest.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('BOOL_AND')) {
        return [
          {
            week: 2,
            round: 5,
            firstKickoff: '2026-11-25T12:00:00Z',
            allCompleted: true,
            lastCompletedKickoff: '2026-11-25T12:00:00Z',
            nextUpcomingKickoff: null,
            hasLive: false,
          },
          {
            week: 2,
            round: 6,
            firstKickoff: tenMinAgo,
            allCompleted: false,
            lastCompletedKickoff: null,
            nextUpcomingKickoff: null,
            hasLive: true,
          },
          {
            week: 3,
            round: 7,
            firstKickoff: '2026-11-30T12:00:00Z',
            allCompleted: false,
            lastCompletedKickoff: null,
            nextUpcomingKickoff: '2026-11-30T12:00:00Z',
            hasLive: false,
          },
        ];
      }
      if (sql.includes('FROM "match" m')) {
        return [
          {
            id: 'm-live',
            leagueId: LEAGUE,
            season: 2,
            week: 2,
            round: 6,
            status: 'in_progress',
            type: 'league',
            scheduledAt: tenMinAgo,
            homeScore: null,
            awayScore: null,
            homeTeamId: HOME,
            homeTeamName: 'Alpha',
            awayTeamId: AWAY,
            awayTeamName: 'Beta',
          },
          {
            id: 'm-next',
            leagueId: LEAGUE,
            season: 2,
            week: 3,
            round: 7,
            status: 'scheduled',
            type: 'league',
            scheduledAt: '2026-11-30T12:00:00Z',
            homeScore: null,
            awayScore: null,
            homeTeamId: AWAY,
            homeTeamName: 'Beta',
            awayTeamId: HOME,
            awayTeamName: 'Alpha',
          },
        ];
      }
      if (sql.includes('FROM match_event e')) {
        return [{ matchId: 'm-live', homeGoals: 1, awayGoals: 0 }];
      }
      return [];
    });

    const service = new LeagueService(
      { query } as never,
      {
        getCurrentSeasonWeek: () => ({
          season: 2,
          week: 2,
          seasonLengthWeeks: 11,
          regularSeasonWeeks: 10,
        }),
      } as never,
    );

    jest.spyOn(service, 'findOne').mockResolvedValue({
      id: LEAGUE,
      name: 'Top Division',
      country: 'CN',
      tier: 1,
      tierDivision: 1,
      maxTeams: 16,
      promotionSlots: 0,
      playoffSlots: 0,
      relegationSlots: 4,
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    jest.spyOn(service, 'getContext').mockResolvedValue({
      league: { id: LEAGUE, name: 'Top Division', tier: 1, tierDivision: 1 },
      tierCount: 1,
      divisionsInTier: 1,
      prev: null,
      next: null,
      up: null,
      down: null,
    });
    jest.spyOn(service, 'getStandings').mockResolvedValue([]);

    const overview = await service.getOverview(LEAGUE);

    expect(overview.hasLiveMatch).toBe(true);
    expect(overview.lastRound).toBe(6);
    expect(overview.nextRound).toBe(7);
    expect(overview.lastMatchday).toHaveLength(1);
    expect(overview.lastMatchday[0]).toMatchObject({
      id: 'm-live',
      homeScore: 1,
      awayScore: 0,
    });
    expect(typeof overview.lastMatchday[0].currentMinute).toBe('number');
    expect(overview.nextMatchday).toHaveLength(1);
    expect(overview.nextMatchday[0].id).toBe('m-next');
  });

  it('builds overview between rounds with progress, last/next matchday, and no live match', async () => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const query = jest.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('BOOL_AND')) {
        return [
          {
            week: 2,
            round: 4,
            firstKickoff: '2026-11-20T12:00:00Z',
            allCompleted: true,
            lastCompletedKickoff: '2026-11-20T12:00:00Z',
            nextUpcomingKickoff: null,
            hasLive: false,
          },
          {
            week: 2,
            round: 5,
            firstKickoff: '2026-11-28T12:00:00Z',
            allCompleted: false,
            lastCompletedKickoff: null,
            nextUpcomingKickoff: '2026-11-28T12:00:00Z',
            hasLive: false,
          },
        ];
      }
      if (sql.includes('FROM "match" m')) {
        return [
          {
            id: 'm-1',
            leagueId: LEAGUE,
            season: 2,
            week: 2,
            round: 4,
            status: 'completed',
            type: 'league',
            scheduledAt: '2026-11-20T12:00:00Z',
            homeScore: 2,
            awayScore: 1,
            homeTeamId: HOME,
            homeTeamName: 'Alpha',
            awayTeamId: AWAY,
            awayTeamName: 'Beta',
          },
          {
            id: 'm-2',
            leagueId: LEAGUE,
            season: 2,
            week: 2,
            round: 5,
            status: 'scheduled',
            type: 'league',
            scheduledAt: '2026-11-28T12:00:00Z',
            homeScore: null,
            awayScore: null,
            homeTeamId: AWAY,
            homeTeamName: 'Beta',
            awayTeamId: HOME,
            awayTeamName: 'Alpha',
          },
        ];
      }
      return [];
    });

    const service = new LeagueService(
      { query } as never,
      {
        getCurrentSeasonWeek: () => ({
          season: 2,
          week: 2,
          seasonLengthWeeks: 11,
          regularSeasonWeeks: 10,
        }),
      } as never,
    );

    jest.spyOn(service, 'findOne').mockResolvedValue({
      id: LEAGUE,
      name: 'Top Division',
      country: 'CN',
      tier: 1,
      tierDivision: 1,
      maxTeams: 16,
      promotionSlots: 0,
      playoffSlots: 0,
      relegationSlots: 4,
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    jest.spyOn(service, 'getContext').mockResolvedValue({
      league: { id: LEAGUE, name: 'Top Division', tier: 1, tierDivision: 1 },
      tierCount: 1,
      divisionsInTier: 1,
      prev: null,
      next: null,
      up: null,
      down: null,
    });
    jest.spyOn(service, 'getStandings').mockResolvedValue([]);

    const overview = await service.getOverview(LEAGUE);

    expect(overview.progress).toEqual({
      season: 2,
      week: 2,
      current: 2,
      total: 2,
      completed: 1,
    });
    expect(overview.hasLiveMatch).toBe(false);
    expect(overview.lastMatchweek).toBe(2);
    expect(overview.nextMatchweek).toBe(2);
    expect(overview.lastRound).toBe(4);
    expect(overview.nextRound).toBe(5);
    expect(overview.lastMatchday).toHaveLength(1);
    expect(overview.lastMatchday[0].homeScore).toBe(2);
    expect(overview.nextMatchday).toHaveLength(1);
    expect(overview.nextMatchday[0].homeScore).toBeNull();
    // Every match query must carry league_id and is_youth = false guards.
    for (const call of calls) {
      expect(call.sql).toContain('m.league_id = $1');
      expect(call.sql).toContain('m.is_youth = false');
    }
  });

  it('returns lightweight fixtures scoped to league + season without leaking live scores', async () => {
    const query = jest.fn(async () => [
      {
        id: 'm-live',
        leagueId: LEAGUE,
        season: 2,
        week: 2,
        round: 2,
        status: 'in_progress',
        type: 'league',
        scheduledAt: '2026-11-28T12:00:00Z',
        homeScore: null,
        awayScore: null,
        homeTeamId: HOME,
        homeTeamName: 'Alpha',
        awayTeamId: AWAY,
        awayTeamName: 'Beta',
      },
    ]);

    const service = new LeagueService(
      { query } as never,
      {
        getCurrentSeasonWeek: () => ({
          season: 2,
          week: 2,
          seasonLengthWeeks: 11,
          regularSeasonWeeks: 10,
        }),
      } as never,
    );

    jest.spyOn(service, 'findOne').mockResolvedValue({
      id: LEAGUE,
      name: 'Top Division',
      country: 'CN',
      tier: 1,
      tierDivision: 1,
      maxTeams: 16,
      promotionSlots: 0,
      playoffSlots: 0,
      relegationSlots: 4,
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const fixtures = await service.getFixtures(LEAGUE);

    expect(fixtures.season).toBe(2);
    expect(fixtures.hasLiveMatch).toBe(true);
    expect(fixtures.matches).toHaveLength(1);
    expect(fixtures.matches[0].homeScore).toBeNull();
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("CASE WHEN m.status = 'completed'"),
      [LEAGUE, 2],
    );
  });
});

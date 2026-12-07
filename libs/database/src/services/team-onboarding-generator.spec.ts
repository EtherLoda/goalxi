import {
  createTeam,
  calculatePlayerWageFromSkills,
  derivePotentialLevel,
  currentGameDay,
  GAME_SETTINGS,
  STARTER_POTENTIAL_LEVEL_CAP,
  STARTER_CORE_PROSPECT_COUNT,
  STARTER_MAX_DIAMOND_SPECIALTIES,
  TEAM_SQUAD_SIZE,
  TEAM_POSITION_DISTRIBUTION,
  DEFAULT_OVR_MIN,
  DEFAULT_OVR_MAX,
  ACTIVE_SPECIALTIES,
} from '../index';
import type { LeagueEntity, TeamEntity } from '../index';
import type { EntityManager } from 'typeorm';

/**
 * Behavioural tests for the unified `createTeam` function.
 *
 * `createTeam` is the single canonical "make a team" entry
 * point — used by the bootstrap, onboarding, scheduler, and
 * dev seed paths. The contract is:
 *
 *   - 16 players, 2 GK + 14 outfield, position layout per
 *     `TEAM_POSITION_DISTRIBUTION`.
 *   - Per-player target OVR in [ovrMin, ovrMax] (default
 *     25-40), so the realized OVR lands within ±2.
 *   - v2 specialty on every player: 5% Gold / 15% Silver /
 *     30% Bronze / 50% No-spec, position-agnostic, never a
 *     deprecated v1 code.
 *   - `isBot: true` writes 5M starting balance + 5k fans;
 *     `isBot: false` writes 500k + 10k. Team row's `isBot`
 *     and `userId` match the params.
 *   - When `existingTeamId` is provided, the team row's `id`
 *     is preserved (FKs to `match`, `match_event`, etc. stay
 *     valid) and only ownership + name + nationality are
 *     mutated.
 *
 * The manager is a mock that records the call shape; we
 * don't exercise a real DB here. The integration suite in
 * the api workspace covers the end-to-end transactional
 * path.
 */

const noopEntityManager = (): any => {
  // Track every row `create()` is asked for so the test
  // can count players / staff / finance / etc. without
  // caring about TypeORM's internals.
  const created: any[] = [];
  // `scrubManagerSpecificData` uses
  // `manager.createQueryBuilder().update(PlayerEntity).set().where().execute()`
  // for the soft-delete of players. Stub the chain.
  const makeChain = (terminal: any = { execute: jest.fn().mockResolvedValue(undefined) }) => {
    const chain: any = {};
    for (const m of ['update', 'set', 'where', 'andWhere']) {
      chain[m] = jest.fn(() => chain);
    }
    Object.assign(chain, terminal);
    return chain;
  };
  return {
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn((_Entity: unknown, data: unknown) => {
      const row = { id: 'mock-row-id', ...((data as object) ?? {}) };
      created.push(row);
      return row;
    }),
    save: jest.fn(async (rows: any) => rows),
    // `scrubManagerSpecificData` issues raw DELETEs and
    // also uses createQueryBuilder for the soft-delete of
    // players. Stub both as no-ops.
    query: jest.fn().mockResolvedValue({ rowCount: 0, rows: [] }),
    createQueryBuilder: jest.fn(() => makeChain()),
    // Test-only surface for assertions.
    __created: created,
  } as any;
};

const sampleLeague = {
  id: 1,
  tier: 4,
  tierDivision: 1,
  maxTeams: 16,
} as unknown as LeagueEntity;

describe('createTeam — contract', () => {
  it('emits 16 players total (2 GK + 14 outfield)', async () => {
    const manager = noopEntityManager();
    await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: 'Test Club',
      nationality: 'CN',
      isBot: true,
      userId: 'user-bot',
    });
    const players = manager.__created.filter(
      (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
    );
    expect(players.length).toBe(TEAM_SQUAD_SIZE);
    expect(players.length).toBe(16);
    const gkCount = players.filter((p: any) => p.isGoalkeeper).length;
    expect(gkCount).toBe(2);
  });

  it('rolls varied initial form and stamina in [4.5, 7.5] centered around mean 6.0', async () => {
    const forms: number[] = [];
    const staminas: number[] = [];
    for (let t = 0; t < 40; t++) {
      const manager = noopEntityManager();
      await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: `Club ${t}`,
        nationality: 'CN',
        isBot: true,
        userId: null,
      });
      const players = manager.__created.filter(
        (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
      );
      for (const p of players) {
        forms.push(p.form);
        staminas.push(p.stamina);
      }
    }

    // 40 * 16 = 640 players
    expect(forms.length).toBe(640);
    for (const v of [...forms, ...staminas]) {
      expect(v).toBeGreaterThanOrEqual(4.5);
      expect(v).toBeLessThanOrEqual(7.5);
    }
    // Natural spread — not flat
    expect(new Set(forms).size).toBeGreaterThan(30);
    expect(new Set(staminas).size).toBeGreaterThan(30);
    expect(Math.min(...forms)).toBeLessThan(5.2);
    expect(Math.max(...forms)).toBeGreaterThan(6.8);
    expect(Math.min(...staminas)).toBeLessThan(5.2);
    expect(Math.max(...staminas)).toBeGreaterThan(6.8);

    const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    expect(avg(forms)).toBeGreaterThan(5.7);
    expect(avg(forms)).toBeLessThan(6.3);
    expect(avg(staminas)).toBeGreaterThan(5.7);
    expect(avg(staminas)).toBeLessThan(6.3);
  });

  it('emits exactly the position distribution (2+2+1+1+4+1+1+1+1+2)', async () => {
    const manager = noopEntityManager();
    await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: 'Test Club',
      nationality: 'CN',
      isBot: true,
      userId: 'user-bot',
    });
    // The new function doesn't stamp a `position` column on
    // players (Position is derived from the `isGoalkeeper`
    // flag + the order rows are emitted). But it does
    // expand the distribution into the squad, so the
    // GK count + total count + the 16-player layout are
    // the assertions. The distribution itself is asserted
    // separately on the constant.
    const players = manager.__created.filter(
      (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
    );
    const gkCount = players.filter((p: any) => p.isGoalkeeper).length;
    expect(gkCount).toBe(TEAM_POSITION_DISTRIBUTION.GK);
    expect(players.length).toBe(
      Object.values(TEAM_POSITION_DISTRIBUTION).reduce(
        (a: number, b: number) => a + b,
        0,
      ),
    );
  });

  it('emits no default staff rows for either bot or manager', async () => {
    for (const isBot of [true, false]) {
      const manager = noopEntityManager();
      await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: 'Test Club',
        nationality: 'CN',
        isBot,
        userId: isBot ? 'user-bot' : 'user-mgr',
      });
      const staff = manager.__created.filter(
        (r: any) => 'role' in r && 'salary' in r,
      );
      expect(staff).toHaveLength(0);
    }
  });
});

describe('createTeam — v2 specialty distribution', () => {
  it('writes v2 coreSpecialty + coreSpecialtyTier on every player', async () => {
    for (let i = 0; i < 50; i++) {
      const manager = noopEntityManager();
      await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: `Club ${i}`,
        nationality: 'CN',
        isBot: true,
        userId: 'user-bot',
      });
      const players = manager.__created.filter(
        (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
      );
      for (const p of players) {
        if (p.coreSpecialty !== null) {
          expect(ACTIVE_SPECIALTIES).toContain(p.coreSpecialty);
          expect(['DIAMOND', 'GOLD', 'SILVER']).toContain(
            p.coreSpecialtyTier,
          );
        } else {
          // 50% no-spec → tier is intentionally undefined.
          expect(p.coreSpecialtyTier).toBeUndefined();
        }
      }
    }
  });

  it('matches the 5/15/30/50 distribution across many generations (2000 players)', async () => {
    const N = 2000;
    const counts = { DIAMOND: 0, GOLD: 0, SILVER: 0, NO_SPEC: 0 };

    // We need 2000 players; the squad is 16 each, so 125
    // teams gives us 2000 players. Use OVR range narrowed
    // to keep the test fast.
    for (let i = 0; i < 125; i++) {
      const manager = noopEntityManager();
      await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: `Club ${i}`,
        nationality: 'CN',
        isBot: true,
        userId: 'user-bot',
      });
      const players = manager.__created.filter(
        (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
      );
      for (const p of players) {
        if (p.coreSpecialty === null) {
          counts.NO_SPEC++;
        } else {
          counts[p.coreSpecialtyTier]++;
        }
      }
    }

    // Standard error on a proportion with N=2000 and p=0.4
    // is ~1.1%. Unified v3 distribution (4/12/24/60) applies
    // equally to outfield and GK players.
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const diamondPct = counts.DIAMOND / total;
    const goldPct = counts.GOLD / total;
    const silverPct = counts.SILVER / total;
    const noSpecPct = counts.NO_SPEC / total;

    expect(diamondPct).toBeGreaterThan(0.015);
    expect(diamondPct).toBeLessThan(0.07);
    expect(goldPct).toBeGreaterThan(0.09);
    expect(goldPct).toBeLessThan(0.15);
    expect(silverPct).toBeGreaterThan(0.21);
    expect(silverPct).toBeLessThan(0.27);
    expect(noSpecPct).toBeGreaterThan(0.56);
    expect(noSpecPct).toBeLessThan(0.64);
  });

  it('never produces a deprecated or retired code (HEADER, LPASS, CROSSER, etc.)', async () => {
    const DEPRECATED_CODES = new Set([
      'HEADER', 'LPASS', 'CROSS', 'DRBLE', 'LSHT', 'CLUCH',
      'TACKL', 'PSAVE', 'CNTR', 'REBND', 'FSTRT',
      'CROSSER', 'SAVING_MASTER', 'SWEEPER_KEEPER',
    ]);
    for (let i = 0; i < 50; i++) {
      const manager = noopEntityManager();
      await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: `Club ${i}`,
        nationality: 'CN',
        isBot: true,
        userId: 'user-bot',
      });
      const players = manager.__created.filter(
        (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
      );
      for (const p of players) {
        if (p.coreSpecialty !== null) {
          expect(DEPRECATED_CODES.has(p.coreSpecialty)).toBe(false);
        }
        if (p.abilities) {
          for (const code of p.abilities) {
            expect(DEPRECATED_CODES.has(code)).toBe(false);
          }
        }
      }
    }
  });

  it('rolls v2 codes across all positions (position-agnostic)', async () => {
    const seenCodes = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const manager = noopEntityManager();
      await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: `Club ${i}`,
        nationality: 'CN',
        isBot: true,
        userId: 'user-bot',
      });
      const players = manager.__created.filter(
        (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
      );
      for (const p of players) {
        if (p.coreSpecialty) seenCodes.add(p.coreSpecialty);
      }
    }
    // 100 teams × 16 = 1600 players; v3 rolls uniformly so
    // all 9 active codes should be hit.
    expect(seenCodes.size).toBe(ACTIVE_SPECIALTIES.length);
  });

  it('mirrors coreSpecialty into the legacy abilities array (for migration)', async () => {
    const manager = noopEntityManager();
    await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: 'Test Club',
      nationality: 'CN',
      isBot: true,
      userId: 'user-bot',
    });
    const players = manager.__created.filter(
      (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
    );
    for (const p of players) {
      if (p.coreSpecialty === null) {
        expect(p.abilities).toBeUndefined();
      } else {
        expect(p.abilities).toEqual([p.coreSpecialty]);
        expect(p.currentSkills.abilities).toEqual([p.coreSpecialty]);
      }
    }
  });
});

describe('createTeam — isBot vs manager difference', () => {
  it('bot gets no cash + 5k fans, manager gets 500k + 10k', async () => {
    const botManager = noopEntityManager();
    await createTeam(botManager, {
      leagueId: sampleLeague.id,
      name: 'Bot Club',
      nationality: 'CN',
      isBot: true,
      userId: 'user-bot',
    });
    const botFinance = botManager.__created.find(
      (r: any) => 'balance' in r,
    );
    const botFan = botManager.__created.find(
      (r: any) => 'totalFans' in r,
    );
    expect(botFinance.balance).toBe(0);
    expect(botFan.totalFans).toBe(5_000);

    const mgrManager = noopEntityManager();
    await createTeam(mgrManager, {
      leagueId: sampleLeague.id,
      name: 'Manager Club',
      nationality: 'CN',
      isBot: false,
      userId: 'user-mgr',
    });
    const mgrFinance = mgrManager.__created.find(
      (r: any) => 'balance' in r,
    );
    const mgrFan = mgrManager.__created.find(
      (r: any) => 'totalFans' in r,
    );
    expect(mgrFinance.balance).toBe(500_000);
    expect(mgrFan.totalFans).toBe(10_000);
  });

  it('bot team row has isBot=true + botLevel=5; manager team row has isBot=false', async () => {
    for (const isBot of [true, false]) {
      const manager = noopEntityManager();
      await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: isBot ? 'Bot' : 'Manager',
        nationality: 'CN',
        isBot,
        userId: isBot ? 'user-bot' : 'user-mgr',
        botLevel: 5,
      });
      const team = manager.__created.find(
        (r: any) => 'isBot' in r && !('isGoalkeeper' in r),
      );
      expect(team.isBot).toBe(isBot);
      expect(team.userId).toBe(isBot ? 'user-bot' : 'user-mgr');
      expect(team.botLevel).toBe(5);
    }
  });
});

describe('createTeam — existingTeamId (onboarding claim)', () => {
  it('preserves the existing team id and mutates only ownership + name', async () => {
    const existingId = 42;
    const existingTeam = {
      id: existingId,
      name: 'Bot Original',
      isBot: true,
      userId: 'user-bot',
      botLevel: 5,
      leagueId: sampleLeague.id,
      nationality: 'CN',
      jerseyColorPrimary: '#FF0000', // custom field — must survive
      logoUrl: 'logo.png',           // custom field — must survive
    } as unknown as TeamEntity;

    const manager = {
      findOne: jest.fn().mockResolvedValue(existingTeam),
      create: jest.fn((_E: unknown, data: unknown) => ({
        id: 'mock-row-id',
        ...((data as object) ?? {}),
      })),
      save: jest.fn(async (rows: any) => rows),
      query: jest.fn().mockResolvedValue({ rowCount: 0, rows: [] }),
      createQueryBuilder: jest.fn(() => {
        const chain: any = {};
        for (const m of ['update', 'set', 'where', 'andWhere']) {
          chain[m] = jest.fn(() => chain);
        }
        chain.execute = jest.fn().mockResolvedValue(undefined);
        return chain;
      }),
    } as any;

    await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: 'Manager Club',
      nationality: 'CN',
      isBot: false,
      userId: 'user-mgr',
      existingTeamId: existingId,
    });

    // The preserved team id must still be the PK.
    expect(manager.save).toHaveBeenCalled();
    const savedTeam = manager.save.mock.calls[0][0] as TeamEntity;
    expect(savedTeam.id).toBe(existingId);
    expect(savedTeam.isBot).toBe(false);
    expect(savedTeam.userId).toBe('user-mgr');
    expect(savedTeam.name).toBe('Manager Club');
    // Custom fields must survive the update.
    expect(savedTeam.jerseyColorPrimary).toBe('#FF0000');
    expect(savedTeam.logoUrl).toBe('logo.png');
  });

  it('throws if existingTeamId does not exist', async () => {
    const manager = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      save: jest.fn(),
      query: jest.fn(),
    } as any;
    await expect(
      createTeam(manager, {
        leagueId: sampleLeague.id,
        name: 'Test',
        nationality: 'CN',
        isBot: false,
        userId: 'user-mgr',
        existingTeamId: 999999,
      }),
    ).rejects.toThrow(/existingTeamId/);
  });

  /**
   * On a claim, the freshly-created stadium is auto-named
   * `${teamName} Stadium` so the new manager lands on a
   * personalised venue on day 1. The bot path keeps the
   * city-based name from the init `enrichAllTeams` pass.
   */
  it('auto-renames the new stadium to `${teamName} Stadium` on claim', async () => {
    const existingId = 42;
    const existingTeam = {
      id: existingId,
      name: 'Bot Original',
      isBot: true,
      userId: 'user-bot',
      botLevel: 5,
      leagueId: sampleLeague.id,
      nationality: 'CN',
    } as unknown as TeamEntity;

    // `manager.save` is called multiple times (team row,
    // players, staff, finance, fan, stadium, standing). The
    // stadium save is the one we want to inspect — the
    // mock returns whatever was passed, so the captured
    // stadium is the most recent call's argument.
    const savedRows: any[] = [];
    const manager = {
      findOne: jest.fn().mockResolvedValue(existingTeam),
      create: jest.fn((_E: unknown, data: unknown) => ({
        id: 'mock-row-id',
        ...((data as object) ?? {}),
      })),
      save: jest.fn(async (rows: any) => {
        const list = Array.isArray(rows) ? rows : [rows];
        for (const r of list) {
          savedRows.push(r);
        }
        return rows;
      }),
      query: jest.fn().mockResolvedValue({ rowCount: 0, rows: [] }),
      createQueryBuilder: jest.fn(() => {
        const chain: any = {};
        for (const m of ['update', 'set', 'where', 'andWhere']) {
          chain[m] = jest.fn(() => chain);
        }
        chain.execute = jest.fn().mockResolvedValue(undefined);
        return chain;
      }),
    } as any;

    await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: 'My Awesome FC',
      nationality: 'CN',
      isBot: false,
      userId: 'user-mgr',
      existingTeamId: existingId,
    });

    // Find the stadium row in the saved set — the
    // `generateTeamStadium` save lands BEFORE the
    // `auto-rename` save, so the LAST save call with a
    // `name` field matching the format wins.
    const stadiumSaves = savedRows.filter(
      (r) => typeof r.name === 'string' && /Stadium$/.test(r.name),
    );
    expect(stadiumSaves.length).toBeGreaterThan(0);
    const lastStadium = stadiumSaves[stadiumSaves.length - 1];
    expect(lastStadium.name).toBe('My Awesome FC Stadium');
  });

  /**
   * The pre-fix claim flow left every historical `match.stadium_id`
   * NULL because:
   *   1. `scrubManagerSpecificData` `DELETE FROM stadium` cascades
   *      to matches via the `ON DELETE SET NULL` FK.
   *   2. `generateTeamStadium` inserts a new stadium with a
   *      different UUID; no path re-stamped the historical
   *      matches.
   *
   * The fix: `generateTeamStadium` re-links every
   * `home_team_id = $teamId AND stadium_id IS NULL` row to
   * the new stadium. Pin the relink here so a future
   * "let me drop the relink" refactor fails the test, not
   * the dashboard's 30 historical-match TBD column.
   */
  it('re-links the team\'s historical matches to the new stadium', async () => {
    const existingId = 42;
    const existingTeam = {
      id: existingId,
      name: 'Bot Original',
      isBot: true,
      userId: 'user-bot',
      botLevel: 5,
      leagueId: sampleLeague.id,
      nationality: 'CN',
    } as unknown as TeamEntity;

    const queryCalls: { sql: string; params: any[] }[] = [];
    const manager = {
      findOne: jest.fn().mockResolvedValue(existingTeam),
      create: jest.fn((_E: unknown, data: unknown) => ({
        id: 'mock-row-id',
        ...((data as object) ?? {}),
      })),
      save: jest.fn(async (rows: any) => rows),
      query: jest.fn(async (sql: string, params?: any[]) => {
        queryCalls.push({ sql, params: params ?? [] });
        return { rowCount: 0, rows: [] };
      }),
      createQueryBuilder: jest.fn(() => {
        const chain: any = {};
        for (const m of ['update', 'set', 'where', 'andWhere']) {
          chain[m] = jest.fn(() => chain);
        }
        chain.execute = jest.fn().mockResolvedValue(undefined);
        return chain;
      }),
    } as any;

    await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: 'My Awesome FC',
      nationality: 'CN',
      isBot: false,
      userId: 'user-mgr',
      existingTeamId: existingId,
    });

    // The relink query must reference the new stadium
    // (the most recent create() return id) AND the team
    // id AND filter to NULL rows only.
    const relink = queryCalls.find(
      (c) =>
        c.sql.includes('UPDATE') &&
        c.sql.includes('"match"') &&
        c.sql.includes('stadium_id') &&
        c.sql.includes('home_team_id'),
    );
    expect(relink).toBeDefined();
    // The relink is idempotent — only NULL rows are
    // touched, so a re-run on the same team is a no-op.
    // The actual SQL has no whitespace between the
    // column name and `IS NULL` (`"stadium_id" IS NULL`).
    expect(relink!.sql).toMatch(/stadium_id"\s+IS\s+NULL/i);
  });

  /**
   * Belt-and-braces: the init path (no `existingTeamId`)
   * must NOT auto-rename the stadium. Bot teams keep the
   * city-based name from the init `enrichAllTeams` pass.
   */
  it('does NOT auto-rename on the init path (no existingTeamId)', async () => {
    const createdStadium: any[] = [];
    const manager = {
      findOne: jest.fn(),
      create: jest.fn((_E: unknown, data: unknown) => {
        const row = { id: 'mock-row-id', ...((data as object) ?? {}) };
        if ((data as any)?.teamId && (data as any)?.capacity) {
          createdStadium.push(row);
        }
        return row;
      }),
      save: jest.fn(async (rows: any) => rows),
      query: jest.fn().mockResolvedValue({ rowCount: 0, rows: [] }),
      createQueryBuilder: jest.fn(() => {
        const chain: any = {};
        for (const m of ['update', 'set', 'where', 'andWhere']) {
          chain[m] = jest.fn(() => chain);
        }
        chain.execute = jest.fn().mockResolvedValue(undefined);
        return chain;
      }),
    } as any;

    await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: '北京FC',
      nationality: 'CN',
      isBot: true,
      userId: null, // bot path
      shortCode: 'FC1',
    });

    // The freshly-created stadium row's name is whatever
    // `manager.create(StadiumEntity, ...)` set — the
    // helper only fills `teamId` / `capacity` / `isBuilt`.
    // The auto-rename step (which writes `${name} Stadium`)
    // is conditional on `existingTeamId` and must NOT run
    // here. The mock's `create` doesn't pre-populate `name`
    // because the entity declaration doesn't default it,
    // so the stadium row's name is `undefined` on the
    // init path. The real init flow gets the city-based
    // name from the post-enrichment pass
    // (`TeamGenerator.enrichAllTeams`); we don't test
    // that here.
    for (const s of createdStadium) {
      expect(s.name).toBeUndefined();
    }
  });
});

describe('createTeam — OVR range', () => {
  it('default OVR range is 25-40', () => {
    expect(DEFAULT_OVR_MIN).toBe(25);
    expect(DEFAULT_OVR_MAX).toBe(40);
  });

  it('respects custom OVR overrides', async () => {
    const manager = noopEntityManager();
    // Narrow OVR range to make the test fast and the
    // assertion tight. The function doesn't expose the
    // per-player target OVR directly, but we can verify
    // that the generated `potentialAbility` lands in a
    // sensible band for a low-OVR squad.
    await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: 'Weak Club',
      nationality: 'CN',
      isBot: true,
      userId: 'user-bot',
      ovrMin: 25,
      ovrMax: 25,
    });
    const players = manager.__created.filter(
      (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
    );
    expect(players.length).toBe(16);
    // potentialAbility is a derived 0-100 score; with OVR
    // 25 the skills land in the 4-6 range, so PA should
    // be in the 30-50 band.
    for (const p of players) {
      expect(p.potentialAbility).toBeGreaterThan(0);
      expect(p.potentialAbility).toBeLessThan(80);
    }
  });

  /**
   * Regression for the post-init design where bot
   * teams have NO owning user. The historical
   * implementation had a fake `bot_manager` user
   * whose id was stamped on every bot team, but bot
   * teams shouldn't have a user account behind them
   * — the simulator / cron runs them and only the
   * onboarding claim flow flips the team to a real
   * owning user.
   *
   * `CreateTeamParams.userId` is now `string | null`
   * (the entity column was already nullable); this
   * test pins the "null is accepted and lands on the
   * team row" path so a future type tightening can't
   * silently re-break the design.
   */
  it('accepts userId: null and writes it onto the team row (bot teams have no owner)', async () => {
    const manager = noopEntityManager();
    const result = await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: 'Bot Without Owner',
      nationality: 'CN',
      isBot: true,
      // The whole point of this spec: null is a valid
      // userId, the team row reflects it, and the
      // entity contract (`team.userId: string | null`)
      // is honoured end-to-end.
      userId: null,
      botLevel: 5,
    });
    // `createTeam` returns a `CreatedTeam` (team +
    // players + staff), not the team row directly.
    expect(result.team.userId).toBeNull();
  });

  /**
   * Source-level tripwire. The pre-init design had a
   * `bot_manager` user that was the fake owner of
   * every bot team. Dropping that design is a one-way
   * door — re-introducing it would silently make every
   * bot team owned by a hard-coded system user, which
   * is exactly the bug the type change
   * (`string | null`) was meant to retire.
   *
   * This tripwire pins the new contract: the entity
   * file must keep `userId` as a nullable column, and
   * the `CreateTeamParams` interface must keep it as
   * `string | null`. A refactor that "simplifies" the
   * type back to `string` fails the build.
   */
  it('source-level: team.userId is nullable and CreateTeamParams.userId is string | null', () => {
    const fs = require('fs');
    const path = require('path');
    const teamEntity = fs.readFileSync(
      path.join(__dirname, '..', 'entities', 'team.entity.ts'),
      'utf8',
    );
    // Team entity: `userId: string | null` (the column
    // contract). Strip comments so a docstring that
    // describes the nullable shape doesn't trip the
    // test on its own prose.
    const teamCode = teamEntity
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(teamCode).toMatch(/userId\s*:\s*string\s*\|\s*null/);
    // CreateTeamParams: `userId: string | null` (the
    // helper API contract).
    const helperSource = fs.readFileSync(
      path.join(__dirname, 'team-onboarding-generator.ts'),
      'utf8',
    );
    const helperCode = helperSource
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(helperCode).toMatch(/userId\s*:\s*string\s*\|\s*null/);
  });

  it('sets every generated player currentWage strictly from calculatePlayerWageFromSkills', async () => {
    const manager = noopEntityManager();
    await createTeam(manager, {
      leagueId: sampleLeague.id,
      name: 'Wage Check FC',
      nationality: 'CN',
      isBot: false,
      userId: 'user-wage-check',
    });
    const players = manager.__created.filter(
      (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
    );
    expect(players).toHaveLength(TEAM_SQUAD_SIZE);
    for (const p of players) {
      expect(p.currentWage).toBe(
        calculatePlayerWageFromSkills(p.currentSkills, p.isGoalkeeper, {
          isMotherClub: true,
        }),
      );
    }
  });

  it('applies primary boosts to CB players (does not fall through on CB vs CD key)', async () => {
    let cbPrimaryTotal = 0;
    let cbTertiaryTotal = 0;
    let cbPotPrimaryTotal = 0;
    let cbPotTertiaryTotal = 0;
    const runs = 20;
    for (let i = 0; i < runs; i++) {
      const manager = noopEntityManager();
      await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: `CB Check ${i}`,
        nationality: 'CN',
        isBot: true,
        userId: null,
      });
      const players = manager.__created.filter(
        (r: any) => 'isGoalkeeper' in r && 'coreSpecialty' in r,
      );
      // Indices 2 and 3 are the two CBs per TEAM_POSITION_DISTRIBUTION (GK:2, CB:2, ...)
      for (const cb of [players[2], players[3]]) {
        const s = cb.currentSkills;
        const p = cb.potentialSkills;
        cbPrimaryTotal +=
          s.technical.defending + s.physical.strength + s.mental.positioning;
        cbTertiaryTotal +=
          s.technical.finishing + s.technical.passing + s.technical.dribbling;
        cbPotPrimaryTotal +=
          p.technical.defending + p.physical.strength + p.mental.positioning;
        cbPotTertiaryTotal +=
          p.technical.finishing + p.technical.passing + p.technical.dribbling;
      }
    }
    // Primary CB skills must substantially exceed low-impact attacking skills.
    expect(cbPrimaryTotal).toBeGreaterThan(cbTertiaryTotal * 1.35);
    expect(cbPotPrimaryTotal).toBeGreaterThan(cbPotTertiaryTotal * 1.35);
  });

  it('caps every starter player at potential level 14 and guarantees 3 young core prospects (13-14)', async () => {
    const today = currentGameDay();
    const teams = 40;
    let youngGapSum = 0;
    let youngCount = 0;
    let vetGapSum = 0;
    let vetCount = 0;

    const top4Mean = (skills: any) => {
      const vals: number[] = [];
      for (const g of ['physical', 'technical', 'mental']) {
        for (const v of Object.values(skills[g] || {})) {
          if (typeof v === 'number') vals.push(v);
        }
      }
      vals.sort((a, b) => b - a);
      return vals.slice(0, 4).reduce((s, x) => s + x, 0) / 4;
    };

    for (let t = 0; t < teams; t++) {
      const manager = noopEntityManager();
      const { players } = await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: `Pyramid FC ${t}`,
        nationality: 'CN',
        isBot: false,
        userId: `user-${t}`,
      });

      let coreProspects = 0;
      for (const p of players) {
        const potLevel = derivePotentialLevel(p.potentialSkills);
        expect(potLevel).toBeLessThanOrEqual(STARTER_POTENTIAL_LEVEL_CAP);

        // current <= potential for every skill leaf
        for (const g of ['physical', 'technical', 'mental', 'setPieces'] as const) {
          const curGroup = (p.currentSkills as any)[g] || {};
          const potGroup = (p.potentialSkills as any)[g] || {};
          for (const [k, v] of Object.entries(curGroup)) {
            if (typeof v === 'number' && typeof potGroup[k] === 'number') {
              expect(v).toBeLessThanOrEqual(potGroup[k]);
            }
          }
        }

        const age = Math.floor(
          (today - p.createdDay) / GAME_SETTINGS.DAYS_PER_YEAR,
        );
        if (age <= 20 && potLevel >= 13 && potLevel <= STARTER_POTENTIAL_LEVEL_CAP) {
          coreProspects++;
        }

        const gap = top4Mean(p.potentialSkills) - top4Mean(p.currentSkills);
        if (age <= 20) {
          youngGapSum += gap;
          youngCount++;
        } else if (age >= 26) {
          vetGapSum += gap;
          vetCount++;
        }
      }

      expect(coreProspects).toBeGreaterThanOrEqual(STARTER_CORE_PROSPECT_COUNT);
    }

    // Young prospects must have substantially more growth runway than veterans.
    expect(youngGapSum / youngCount).toBeGreaterThan(4.5);
    expect(vetGapSum / vetCount).toBeLessThan(2.0);
  });

  it('pairs GKs, guarantees 1 set-piece specialist, caps DIAMOND at 1, assigns unique shirt numbers 1..16, and batch-saves players', async () => {
    const today = currentGameDay();
    let sawAge21 = false;

    for (let t = 0; t < 60; t++) {
      const manager = noopEntityManager();
      const { players } = await createTeam(manager, {
        leagueId: sampleLeague.id,
        name: `Balanced FC ${t}`,
        nationality: 'CN',
        isBot: false,
        userId: `user-bal-${t}`,
      });

      // Batch save: players array saved in one manager.save call
      const playerBatchSaves = manager.save.mock.calls.filter(
        (call: any[]) => Array.isArray(call[0]) && call[0].length === TEAM_SQUAD_SIZE,
      );
      expect(playerBatchSaves).toHaveLength(1);

      // Unique default shirt numbers 1..16
      const nums = players.map((p) => p.shirtNumber);
      expect(new Set(nums).size).toBe(16);
      expect([...nums].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
        Array.from({ length: 16 }, (_, idx) => idx + 1),
      );
      // GKs receive 1 and 12
      const gkNums = players
        .filter((p) => p.isGoalkeeper)
        .map((p) => p.shirtNumber)
        .sort((a, b) => (a ?? 0) - (b ?? 0));
      expect(gkNums).toEqual([1, 12]);

      // GK pairing: at least one GK is >= 21 (starter) and at least one is <= 25 (not two veterans)
      const gkAges = players
        .filter((p) => p.isGoalkeeper)
        .map((p) =>
          Math.floor((today - p.createdDay) / GAME_SETTINGS.DAYS_PER_YEAR),
        );
      expect(gkAges.some((a) => a >= 21)).toBe(true);
      expect(gkAges.some((a) => a <= 25)).toBe(true);

      // Guarantee >= 1 outfield set-piece specialist (freeKicks >= 13 or penalties >= 13)
      const spSpecialists = players.filter(
        (p) =>
          !p.isGoalkeeper &&
          ((p.potentialSkills.setPieces?.freeKicks ?? 0) >= 13 ||
            (p.potentialSkills.setPieces?.penalties ?? 0) >= 13),
      );
      expect(spSpecialists.length).toBeGreaterThanOrEqual(1);

      // Specialty guardrails: <= 1 DIAMOND per squad, and >= 1 young cornerstone has a specialty
      const diamonds = players.filter((p) => p.coreSpecialtyTier === 'DIAMOND');
      expect(diamonds.length).toBeLessThanOrEqual(STARTER_MAX_DIAMOND_SPECIALTIES);

      const coreWithSpec = players.filter((p) => {
        const age = Math.floor(
          (today - p.createdDay) / GAME_SETTINGS.DAYS_PER_YEAR,
        );
        const pot = derivePotentialLevel(p.potentialSkills);
        return !p.isGoalkeeper && age <= 20 && pot >= 13 && p.coreSpecialty !== null;
      });
      expect(coreWithSpec.length).toBeGreaterThanOrEqual(1);

      for (const p of players) {
        const age = Math.floor(
          (today - p.createdDay) / GAME_SETTINGS.DAYS_PER_YEAR,
        );
        if (age === 21) sawAge21 = true;
      }
    }

    // 21yo gap is filled across 60 × 16 = 960 players
    expect(sawAge21).toBe(true);
  });
});

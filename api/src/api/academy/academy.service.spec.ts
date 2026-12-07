import { AcademyService } from './academy.service';

const TEAM_ID = 'team-1';

function buildTeam() {
  return {
    id: TEAM_ID,
    name: 'Test FC',
    eloRating: 1500,
    nationality: 'CN',
  } as any;
}

function buildHarness() {
  let stored: any = null;
  const savedYouth: any[] = [];
  let nextId = 1;
  const academyRepo = {
    findOneBy: jest.fn(async () => stored),
    create: jest.fn((row: any) => row),
    save: jest.fn(async (row: any) => {
      stored = { id: 'academy-1', ratings: undefined, ...row };
      return stored;
    }),
  };
  const playerRepo = {
    create: jest.fn((row: any) => row),
    save: jest.fn(async (row: any) => row),
    find: jest.fn(async () => []),
    findOneBy: jest.fn(async () => null),
    count: jest.fn(async () => 0),
    delete: jest.fn(async () => ({ affected: 1 })),
  };
  const youthRepo = {
    create: jest.fn((row: any) => row),
    save: jest.fn(async (rows: any) => {
      const list = Array.isArray(rows) ? rows : [rows];
      for (const row of list) {
        if (!row.id) row.id = nextId++;
        if (!savedYouth.includes(row)) savedYouth.push(row);
      }
      return rows;
    }),
    find: jest.fn(async () => savedYouth),
    findOneBy: jest.fn(async () => null),
    count: jest.fn(async () => savedYouth.length),
    delete: jest.fn(async () => ({ affected: 1 })),
  };
  const staffRepo = { find: jest.fn(async () => []), findOne: jest.fn(async () => null) };
  const teamRepo = {
    findOneBy: jest.fn(async () => buildTeam()),
    manager: { getRepository: jest.fn(() => staffRepo) },
  };
  const emptyRepo = () => ({
    find: jest.fn(async () => []),
    findOneBy: jest.fn(async () => null),
    exists: jest.fn(async () => false),
    count: jest.fn(async () => 0),
    save: jest.fn(async (row: any) => row),
  });
  const savedPresets: any[] = [];
  const presetRepo = {
    findOne: jest.fn(async (opts: any) =>
      savedPresets.find(
        (p) =>
          p.teamId === opts?.where?.teamId &&
          p.isYouth === opts?.where?.isYouth &&
          p.isDefault === opts?.where?.isDefault,
      ) ?? null,
    ),
    create: jest.fn((row: any) => row),
    save: jest.fn(async (row: any) => {
      const saved = { id: savedPresets.length + 1, ...row };
      savedPresets.push(saved);
      return saved;
    }),
  };
  const service = new AcademyService(
    academyRepo as any,
    playerRepo as any,
    youthRepo as any,
    teamRepo as any,
    emptyRepo() as any, // logRepo
    emptyRepo() as any, // requestRepo
    emptyRepo() as any, // matchRepo
    emptyRepo() as any, // offerRepo
    staffRepo as any,
    { hire: jest.fn(), fire: jest.fn() } as any,
    { create: jest.fn() } as any, // notifications
    presetRepo as any,
  );
  return {
    service,
    academyRepo,
    staffRepo,
    savedYouth,
    savedPresets,
    getStored: () => stored,
    setStored: (row: any) => {
      stored = row;
    },
  };
}

describe('AcademyService founding (2026-11-17)', () => {
  it('reports no academy until the manager founds one', async () => {
    const { service, academyRepo } = buildHarness();
    const overview = await service.overview('user-1' as any);
    expect(overview.academy).toBeNull();
    expect(overview.counts.total).toBe(0);
    expect(academyRepo.save).not.toHaveBeenCalled();
  });

  it('seeds an ordinary eleven into youth_player on founding', async () => {
    const { service, savedYouth, getStored } = buildHarness();
    const overview = await service.found('user-1' as any, 'Test Youth');

    expect(getStored()).not.toBeNull();
    expect(savedYouth).toHaveLength(11);
    expect(overview.academy).not.toBeNull();

    const keepers = savedYouth.filter((p) => p.isGoalkeeper);
    expect(keepers).toHaveLength(1);
    for (const player of savedYouth) {
      expect(player.academyId).toBe('academy-1');
      expect(player.potentialAbility).toBeGreaterThan(0);
      expect(player.position).toBeNull();
      expect(player.potentialRevealed).toBe(false);
    }
  });

  it('keeps the founding squad ordinary rather than a golden generation', async () => {
    const { service, savedYouth } = buildHarness();
    await service.found('user-1' as any, 'Test Youth');
    const abilities = savedYouth.map((p) => p.potentialAbility as number);
    const average = abilities.reduce((sum, pa) => sum + pa, 0) / abilities.length;
    expect(Math.max(...abilities)).toBeLessThan(75);
    expect(average).toBeLessThan(65);
  });

  it('is idempotent: a second founding adds no players', async () => {
    const { service, savedYouth, savedPresets } = buildHarness();
    await service.found('user-1' as any, 'Test Youth');
    const afterFirst = savedYouth.length;
    await service.found('user-1' as any, 'Test Youth');
    expect(savedYouth).toHaveLength(afterFirst);
    expect(savedPresets).toHaveLength(1);
  });

  it('creates an initial default 4-4-2 youth preset on founding', async () => {
    const { service, savedYouth, savedPresets } = buildHarness();
    await service.found('user-1' as any, 'Test Youth');

    expect(savedPresets).toHaveLength(1);
    const preset = savedPresets[0];
    expect(preset.isYouth).toBe(true);
    expect(preset.isDefault).toBe(true);
    expect(preset.formation).toBe('4-4-2');
    expect(preset.name).toBe('默认阵型');
    const starterIds = Object.values(preset.lineupV2);
    expect(starterIds).toHaveLength(11);
    const youthIds = new Set(savedYouth.map((p) => p.id));
    for (const id of starterIds) {
      expect(youthIds.has(id)).toBe(true);
    }
    const keeper = savedYouth.find((p) => p.isGoalkeeper);
    expect(preset.lineupV2.GK).toBe(keeper.id);
  });
});

describe('AcademyService founding name (2026-11-23)', () => {
  it('requires a name', async () => {
    const { service } = buildHarness();
    await expect(service.found('user-1' as any, '   ')).rejects.toThrow();
  });

  it('rejects a name over 32 characters', async () => {
    const { service } = buildHarness();
    await expect(service.found('user-1' as any, 'x'.repeat(33))).rejects.toThrow();
  });
});

describe('AcademyService observation budget (D23 analyst)', () => {
  const max = (service: AcademyService, academy: any) =>
    (service as any).observationMax(academy) as Promise<number>;

  it('is 1 point a week without an analyst', async () => {
    const { service } = buildHarness();
    expect(await max(service, { analystStaffId: null })).toBe(1);
  });

  it.each([
    [1, 2],
    [2, 3],
    [3, 4],
  ])('is 1 + level with a level-%i analyst (%i points)', async (level, points) => {
    const { service, staffRepo } = buildHarness();
    staffRepo.findOne.mockResolvedValue({
      id: 'a1',
      role: 'youth_analyst',
      level,
      isActive: true,
    } as any);
    expect(await max(service, { analystStaffId: 'a1' })).toBe(points);
  });

  it('ignores an inactive analyst', async () => {
    const { service, staffRepo } = buildHarness();
    staffRepo.findOne.mockResolvedValue({
      id: 'a1',
      role: 'youth_analyst',
      level: 3,
      isActive: false,
    } as any);
    expect(await max(service, { analystStaffId: 'a1' })).toBe(1);
  });

  it('freezes the cap for the week: a mid-week hire does not top up', async () => {
    const { service, staffRepo } = buildHarness();
    const academy: any = { analystStaffId: null, obsWeek: 0, obsPoints: 0, obsMax: 0 };
    await (service as any).refillObservationBudget(academy);
    expect(academy.obsPoints).toBe(1);
    academy.obsPoints = 0;
    academy.analystStaffId = 'a1';
    staffRepo.findOne.mockResolvedValue({
      id: 'a1',
      role: 'youth_analyst',
      level: 3,
      isActive: true,
    } as any);
    await (service as any).refillObservationBudget(academy);
    expect(academy.obsPoints).toBe(0);
    expect(academy.obsMax).toBe(1);
  });
});

describe('AcademyService fixtures & notifications', () => {
  function buildFixtureHarness() {
    const teams: Record<number, any> = {
      353: { id: 353, name: '紫金山巅', userId: 'user-353', nationality: 'CN' },
      337: { id: 337, name: '白玉京', userId: 'user-337', nationality: 'CN' },
      400: { id: 400, name: '第三队', userId: 'user-400', nationality: 'CN' },
    };
    const academies: Record<number, any> = {
      353: { id: 2, teamId: 353, name: '紫金山巅 Youth', rating: 1, capacity: 16, slotPlayerIds: [] },
      337: { id: 1, teamId: 337, name: '小白玉京', rating: 1, capacity: 16, slotPlayerIds: [] },
      400: { id: 3, teamId: 400, name: '第三队青训', rating: 1, capacity: 16, slotPlayerIds: [] },
    };
    const requests: any[] = [];
    const matches: any[] = [];
    let nextReqId = 1;

    const matchCondition = (row: any, cond: any) =>
      Object.entries(cond).every(([k, v]: [string, any]) => {
        if (v && typeof v === 'object' && '_type' in v) {
          if (v._type === 'in') {
            return Array.isArray(v._value) && v._value.includes(row[k]);
          }
          if (v._type === 'not') {
            return row[k] !== v._value;
          }
        }
        return row[k] === v;
      });
    const matchWhere = (row: any, where: any) =>
      Array.isArray(where)
        ? where.some((c) => matchCondition(row, c))
        : matchCondition(row, where);

    const academyRepo = {
      findOneBy: jest.fn(async (w: any) => academies[w.teamId] ?? null),
      create: jest.fn((row: any) => row),
      save: jest.fn(async (row: any) => row),
    };
    const teamRepo = {
      findOneBy: jest.fn(async (w: any) => {
        if (w.userId) return Object.values(teams).find((t) => t.userId === w.userId) ?? null;
        return teams[w.id] ?? null;
      }),
      find: jest.fn(async ({ where }: any) => {
        const ids: number[] = where?.id?._value ?? [];
        return ids.map((id) => teams[id]).filter(Boolean);
      }),
    };
    const requestRepo = {
      create: jest.fn((row: any) => ({ ...row })),
      save: jest.fn(async (row: any) => {
        if (!row.id) {
          row.id = nextReqId++;
          requests.push(row);
        } else {
          const idx = requests.findIndex((r) => r.id === row.id);
          if (idx >= 0) requests[idx] = row;
        }
        return row;
      }),
      find: jest.fn(async ({ where }: any) => requests.filter((r) => matchWhere(r, where))),
      findOneBy: jest.fn(async (where: any) => requests.find((r) => matchWhere(r, where)) ?? null),
    };
    let nextMatchId = 500;
    const matchRepo = {
      create: jest.fn((row: any) => ({ ...row })),
      save: jest.fn(async (row: any) => {
        if (!row.id) {
          row.id = nextMatchId++;
          matches.push(row);
        }
        return row;
      }),
      find: jest.fn(async ({ where }: any) => matches.filter((m) => matchWhere(m, where))),
      exists: jest.fn(async ({ where }: any) => matches.some((m) => matchWhere(m, where))),
    };
    const emptyRepo = () => ({
      find: jest.fn(async () => []),
      findOneBy: jest.fn(async () => null),
      exists: jest.fn(async () => false),
      count: jest.fn(async () => 0),
      save: jest.fn(async (row: any) => row),
    });
    const notifications = { create: jest.fn(async () => ({ id: 'notif-1' })) };

    const service = new AcademyService(
      academyRepo as any,
      emptyRepo() as any,
      emptyRepo() as any,
      teamRepo as any,
      emptyRepo() as any,
      requestRepo as any,
      matchRepo as any,
      emptyRepo() as any,
      { find: jest.fn(async () => []), findOne: jest.fn(async () => null) } as any,
      { hire: jest.fn(), fire: jest.fn() } as any,
      notifications as any,
    );
    // Anchor gameStart to a future Monday so booking window is always open in tests.
    const nextMonday = new Date();
    const daysUntilMon = ((8 - nextMonday.getUTCDay()) % 7) || 7;
    nextMonday.setUTCDate(nextMonday.getUTCDate() + daysUntilMon);
    nextMonday.setUTCHours(0, 0, 0, 0);
    (service as any).gameStart = nextMonday;

    return { service, requests, matches, notifications };
  }

  it('creates a scheduled match on accept, notifies both sides, and shows it to acceptor', async () => {
    const { service, matches, notifications } = buildFixtureHarness();

    const created = await service.createRequest('user-353' as any, 'invite', 337);
    expect(created.status).toBe('open');
    expect(created.fromTeam).toEqual({ id: 353, name: '紫金山巅' });
    expect(created.toTeam).toEqual({ id: 337, name: '白玉京' });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-337',
        type: 'YOUTH_FIXTURE_INVITE',
        messageKey: 'notification.youthFixtureInvite',
        data: expect.objectContaining({
          requestId: created.id,
          fromTeamId: 353,
          teamName: '紫金山巅',
          academyName: '紫金山巅 Youth',
        }),
      }),
    );

    // Accepting creates a real scheduled Wednesday match, notifies inviter, and exposes matchId
    const accepted = await service.acceptRequest('user-337' as any, created.id);
    expect(accepted.status).toBe('accepted');
    expect(accepted.matchId).toBe(500);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      id: 500,
      homeTeamId: 353,
      awayTeamId: 337,
      isYouth: true,
      youthKind: 'academy',
      status: 'scheduled',
    });
    expect(matches[0].scheduledAt.getUTCDay()).toBe(3); // Wednesday
    expect(matches[0].scheduledAt.getUTCHours()).toBe(6); // 06:00 UTC

    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-353',
        type: 'YOUTH_FIXTURE_ACCEPTED',
        messageKey: 'notification.youthFixtureAccepted',
        data: expect.objectContaining({
          requestId: created.id,
          matchId: 500,
          fromTeamId: 337,
          teamName: '白玉京',
          academyName: '小白玉京',
        }),
      }),
    );

    const acceptorFixtures = await service.fixtures('user-337' as any);
    expect(acceptorFixtures.request?.id).toBe(created.id);
    expect(acceptorFixtures.request?.status).toBe('accepted');
    expect(acceptorFixtures.request?.matchId).toBe(500);
    expect(acceptorFixtures.upcoming?.id).toBe(500);
    expect(acceptorFixtures.upcoming?.opponent).toEqual({ id: 353, name: '紫金山巅' });
    expect(acceptorFixtures.incoming).toHaveLength(0);

    // Acceptor cannot double-book into pool or invite another club
    await expect(service.createRequest('user-337' as any, 'pool')).rejects.toThrow();
    // Third team cannot invite an already-booked academy
    await expect(service.createRequest('user-400' as any, 'invite', 337)).rejects.toThrow();
  });

  it('includes completed away youth matches in recent history with flipped score and opponent', async () => {
    const { service, matches } = buildFixtureHarness();
    matches.push({
      id: 99,
      season: 1,
      week: 1,
      isYouth: true,
      youthKind: 'academy',
      status: 'completed',
      homeTeamId: 353,
      awayTeamId: 337,
      homeScore: 1,
      awayScore: 3,
      scheduledAt: new Date(),
    });

    const awayFixtures = await service.fixtures('user-337' as any);
    expect(awayFixtures.recent).toHaveLength(1);
    expect(awayFixtures.recent[0]).toMatchObject({
      id: 99,
      opponent: { id: 353, name: '紫金山巅' },
      homeScore: 3,
      awayScore: 1,
    });

    const homeFixtures = await service.fixtures('user-353' as any);
    expect(homeFixtures.recent).toHaveLength(1);
    expect(homeFixtures.recent[0]).toMatchObject({
      id: 99,
      opponent: { id: 337, name: '白玉京' },
      homeScore: 1,
      awayScore: 3,
    });
  });

  describe('promote', () => {
    function skillsAt(level: number): any {
      return {
        physical: { pace: level, strength: level },
        technical: {
          finishing: level,
          passing: level,
          dribbling: level,
          defending: level,
        },
        mental: { positioning: level, composure: level },
        setPieces: { freeKicks: level, penalties: level },
      };
    }

    function buildPromoteHarness(opts: {
      rating?: number;
      ratingPoints?: number;
      slotPlayerIds?: number[];
      potentialLevel?: number;
      currentLevel?: number;
    }) {
      const academy: any = {
        id: 10,
        teamId: 1,
        name: 'Star Academy',
        rating: opts.rating ?? 1,
        ratingPoints: opts.ratingPoints ?? 0,
        capacity: 16,
        slotPlayerIds: opts.slotPlayerIds ?? [77, 88],
        seasonPromotions: 0,
      };
      const youth: any = {
        id: 77,
        academyId: 10,
        name: 'Li Ming',
        latinName: 'Li Ming',
        nationality: 'CN',
        country: 'CN',
        age: 17,
        createdDay: 1,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        isGoalkeeper: false,
        position: null,
        currentSkills: skillsAt(opts.currentLevel ?? 8),
        potentialSkills: skillsAt(opts.potentialLevel ?? 15),
        potentialAbility: 75,
        experience: 5,
      };
      const team: any = {
        id: 1,
        userId: 'user-1',
        name: 'Star FC',
        nationality: 'CN',
        country: 'CN',
      };

      const academyRepo: any = {
        findOneBy: jest.fn(async () => academy),
        save: jest.fn(async (row: any) => row),
      };
      const youthRepo: any = {
        findOneBy: jest.fn(async () => youth),
        softDelete: jest.fn(async () => ({ affected: 1 })),
      };
      const playerRepo: any = {
        create: jest.fn((row: any) => ({ id: 501, ...row })),
        save: jest.fn(async (row: any) => row),
      };
      const teamRepo: any = {
        findOneBy: jest.fn(async () => team),
      };
      const notifications = { create: jest.fn(async () => ({ id: 'notif-1' })) };
      const emptyRepo = () => ({
        find: jest.fn(async () => []),
        findOneBy: jest.fn(async () => null),
        count: jest.fn(async () => 0),
        save: jest.fn(async (row: any) => row),
      });

      const service = new AcademyService(
        academyRepo,
        playerRepo,
        youthRepo,
        teamRepo,
        emptyRepo() as any,
        emptyRepo() as any,
        emptyRepo() as any,
        emptyRepo() as any,
        emptyRepo() as any,
        { hire: jest.fn(), fire: jest.fn() } as any,
        notifications as any,
      );

      return { service, academy, academyRepo, youthRepo, notifications };
    }

    it('removes promoted youth from slotPlayerIds, credits rating points, and sends level-up news', async () => {
      // Potential 15 -> 25 pts; current skills all 8 -> PA 40 -> +4 ability pts => +29 pts.
      // Starting at 40 pts (★1) -> 69 pts (★2).
      const { service, academy, notifications } = buildPromoteHarness({
        rating: 1,
        ratingPoints: 40,
        slotPlayerIds: [77, 88],
        potentialLevel: 15,
        currentLevel: 8,
      });

      const res = await service.promote('user-1' as any, 77);

      expect(res).toMatchObject({
        id: 501,
        isYouth: false,
        ratingPointsGained: 29,
        ratingPoints: 69,
        rating: 2,
      });
      expect(academy.slotPlayerIds).toEqual([88]);
      expect(academy.ratingPoints).toBe(69);
      expect(academy.rating).toBe(2);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          type: 'YOUTH_PROMOTED',
          messageKey: 'notification.youthPromotedLevelUp',
          data: expect.objectContaining({
            playerId: 501,
            playerName: 'Li Ming',
            points: 29,
            ratingPoints: 69,
            previousRating: 1,
            rating: 2,
          }),
        }),
      );
    });

    it('sends youthPromotedWithPoints when points are gained without changing star level', async () => {
      const { service, notifications } = buildPromoteHarness({
        rating: 2,
        ratingPoints: 60,
        potentialLevel: 13,
        currentLevel: 6,
      });

      await service.promote('user-1' as any, 77);

      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'YOUTH_PROMOTED',
          messageKey: 'notification.youthPromotedWithPoints',
          data: expect.objectContaining({
            points: 18,
            ratingPoints: 78,
            previousRating: 2,
            rating: 2,
          }),
        }),
      );
    });

    it('sends youthPromotedNoPoints when potential <= 10 earns 0 academy points', async () => {
      const { service, notifications } = buildPromoteHarness({
        rating: 2,
        ratingPoints: 60,
        potentialLevel: 10,
        currentLevel: 8,
      });

      const res = await service.promote('user-1' as any, 77);

      expect(res.ratingPointsGained).toBe(0);
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'YOUTH_PROMOTED',
          messageKey: 'notification.youthPromotedNoPoints',
          data: expect.objectContaining({
            points: 0,
            ratingPoints: 60,
            previousRating: 2,
            rating: 2,
          }),
        }),
      );
    });
  });

  describe('observe', () => {
    function skillsAt(level: number): any {
      return {
        physical: { pace: level, strength: level + 1 },
        technical: {
          finishing: level,
          passing: level,
          dribbling: level,
          defending: level,
        },
        goalkeeper: { reflexes: level, handling: level, aerial: level },
        mental: { positioning: level, composure: level },
        setPieces: { freeKicks: level, penalties: level },
      };
    }

    function buildObserveHarness(opts: {
      isGoalkeeper?: boolean;
      youthFog?: any;
      potentialRevealed?: boolean;
      obsPoints?: number;
    } = {}) {
      const team: any = { id: 1, userId: 'user-1', name: 'Star FC' };
      const academy: any = {
        id: 10,
        teamId: 1,
        name: 'Star Academy',
        slotPlayerIds: [],
        obsWeek: 0,
        obsPoints: opts.obsPoints ?? 3,
        obsMax: 3,
        analystStaffId: null,
      };
      const youth: any = {
        id: 77,
        academyId: 10,
        name: 'Chen Hao',
        latinName: 'Chen Hao',
        age: 16,
        daysAlive: 16 * 77 + 10,
        createdDay: 1,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        isGoalkeeper: opts.isGoalkeeper ?? false,
        position: null,
        currentSkills: skillsAt(6),
        potentialSkills: skillsAt(14),
        potentialAbility: 70,
        youthFog: opts.youthFog ?? { skills: {}, fullMatches: 0 },
        potentialRevealed: opts.potentialRevealed ?? false,
      };

      const academyRepo: any = {
        findOneBy: jest.fn(async () => academy),
        save: jest.fn(async (row: any) => row),
      };
      const youthRepo: any = {
        findOneBy: jest.fn(async () => youth),
        save: jest.fn(async (row: any) => row),
      };
      const emptyRepo = () => ({
        find: jest.fn(async () => []),
        findOne: jest.fn(async () => null),
        findOneBy: jest.fn(async () => null),
        count: jest.fn(async () => 0),
        save: jest.fn(async (row: any) => row),
      });

      const service = new AcademyService(
        academyRepo,
        emptyRepo() as any,
        youthRepo,
        { findOneBy: jest.fn(async () => team) } as any,
        emptyRepo() as any,
        emptyRepo() as any,
        emptyRepo() as any,
        emptyRepo() as any,
        emptyRepo() as any,
        { hire: jest.fn(), fire: jest.fn() } as any,
        { create: jest.fn() } as any,
      );
      // Pin obsWeek to match current weekKey so refillObservationBudget keeps obsPoints.
      academy.obsWeek = (service as any).weekKey();

      return { service, academy, youth };
    }

    it('returns revealed current skill details for physical test (prioritizing pace/strength)', async () => {
      const { service } = buildObserveHarness({ obsPoints: 3 });

      const res = await service.observe('user-1' as any, 77, 'physical');

      expect(res.observationPoints).toBe(2);
      expect(res.revealed.potentialLevel).toBeNull();
      expect(res.revealed.skill).not.toBeNull();
      expect(['pace', 'strength']).toContain(res.revealed.skill!.key);
      expect(res.revealed.skill!.side).toBe('current');
      expect(res.revealed.skill!.value).toBe(
        res.revealed.skill!.key === 'pace' ? 6 : 7,
      );
    });

    it('returns revealed potential level and one position-valid skill ceiling for video review', async () => {
      // GK whose GK ceilings are already all known must NOT reveal an outfield skill
      const allGkPotentials = {
        skills: Object.fromEntries(
          [
            'reflexes',
            'handling',
            'aerial',
            'pace',
            'strength',
            'positioning',
            'composure',
            'freeKicks',
            'penalties',
          ].map((k) => [k, { current: 0, potential: 1, hits: 0 }]),
        ),
        fullMatches: 0,
      };
      const { service } = buildObserveHarness({
        isGoalkeeper: true,
        youthFog: allGkPotentials,
        obsPoints: 2,
      });

      const res = await service.observe('user-1' as any, 77, 'review');

      expect(res.observationPoints).toBe(0);
      expect(res.potentialKnown).toBe(true);
      expect(res.revealed.potentialLevel).toBe(14);
      expect(res.revealed.skill).toBeNull();
    });

    it('includes recentReveals only from the academy latest settled week', async () => {
      const { service } = buildObserveHarness();
      const logRepo = (service as any).logRepo;

      // Academy latest settled week is S1 W4; player's latest log matches S1 W4.
      logRepo.findOne.mockResolvedValue({ season: 1, week: 4 });
      logRepo.find.mockResolvedValue([
        {
          playerId: 77,
          season: 1,
          week: 4,
          skillKey: 'pace',
          tpGranted: 12,
          exposureMinutes: 90,
          breakdown: {
            revealedDetails: [{ skill: 'pace', side: 'potential' }],
          },
        },
      ]);

      const detail = await service.playerDetail('user-1' as any, 77);
      expect(detail.recentReveals).toEqual([
        { skill: 'pace', side: 'potential' },
      ]);

      // Once S1 W5 settles, an older S1 W4 player log no longer surfaces NEW badges.
      logRepo.findOne.mockResolvedValue({ season: 1, week: 5 });
      const detailAfterNextTick = await service.playerDetail('user-1' as any, 77);
      expect(detailAfterNextTick.recentReveals).toEqual([]);
    });
  });
});

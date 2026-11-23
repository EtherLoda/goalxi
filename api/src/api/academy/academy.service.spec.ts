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
  );
  return {
    service,
    academyRepo,
    staffRepo,
    savedYouth,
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
      expect(player.position).toBeTruthy();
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
    const { service, savedYouth } = buildHarness();
    await service.found('user-1' as any, 'Test Youth');
    const afterFirst = savedYouth.length;
    await service.found('user-1' as any, 'Test Youth');
    expect(savedYouth).toHaveLength(afterFirst);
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

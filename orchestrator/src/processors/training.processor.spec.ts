import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  TrainingProcessor,
  isReportableConditionChange,
} from './training.processor';
import { LOGGER_SERVICE_PROVIDER } from '../test-utils/test-logger';
import {
  PlayerEntity,
  SystemConfigEntity,
  TeamEntity,
  TrainingRosterLockEntity,
  TrainingRosterLockEntry,
  TrainingUpdateEntity,
  mergePlayerTrainingChanges,
  Uuid,
} from '@goalxi/database';

describe('TrainingProcessor', () => {
  let processor: TrainingProcessor;
  let teamRepo: jest.Mocked<Repository<TeamEntity>>;
  let playerRepo: jest.Mocked<Repository<PlayerEntity>>;
  let dataSource: {
    transaction: jest.Mock;
    _txSave: jest.Mock;
    _txCreate: jest.Mock;
    _txFindOne: jest.Mock;
    _txUpdate: jest.Mock;
    _txInsertExecute: jest.Mock;
    _txInsertQuery: Record<string, jest.Mock>;
    _txManager: { getRepository: jest.Mock };
    _committedWrites: () => number;
  };

  const mockTeamRepo = { find: jest.fn() };
  const mockPlayerRepo = { find: jest.fn() };
  const mockLockRepo = { findOne: jest.fn() };
  const mockTrainingUpdateRepo = { findOne: jest.fn() };

  const buildPlayer = (overrides: Partial<PlayerEntity> = {}): PlayerEntity =>
    ({
      id: 1,
      name: 'P',
      teamId: 't1' as Uuid,
      isYouth: false,
      stamina: 2.99,
      form: 3.2,
      experience: 100,
      fractionalAge: 17,
      recentMatchMinutes: 180,
      currentSkills: {
        physical: { pace: 8, strength: 8 },
        technical: {
          finishing: 8,
          passing: 8,
          dribbling: 8,
          defending: 8,
        },
        mental: { positioning: 8, composure: 8 },
        setPieces: { freeKicks: 8, penalties: 8 },
      },
      potentialSkills: {
        physical: { pace: 17, strength: 17 },
        technical: {
          finishing: 17,
          passing: 17,
          dribbling: 17,
          defending: 17,
        },
        mental: { positioning: 17, composure: 17 },
        setPieces: { freeKicks: 17, penalties: 17 },
      },
      isGoalkeeper: false,
      ...overrides,
    }) as unknown as PlayerEntity;

  const buildTeam = (overrides: Partial<TeamEntity> = {}): TeamEntity =>
    ({
      id: 't1' as Uuid,
      name: 'T1',
      isBot: false,
      userId: 'user-1' as Uuid,
      staminaTrainingIntensity: 0.5,
      ...overrides,
    }) as unknown as TeamEntity;

  const buildEntry = (
    overrides: Partial<TrainingRosterLockEntry> = {},
  ): TrainingRosterLockEntry => ({
    playerId: 1,
    coachId: 'coach-1',
    coachName: 'Coach',
    coachLevel: 3,
    trainingCategory: 'technical',
    trainedSkill: 'passing',
    ...overrides,
  });

  const buildLock = (
    overrides: Partial<TrainingRosterLockEntity> = {},
  ): TrainingRosterLockEntity =>
    ({
      id: 'lock-1',
      teamId: 't1',
      season: 1,
      week: 1,
      lockedAt: new Date(),
      staminaIntensity: 0.1,
      fitnessCoachBonus: 1,
      entries: [buildEntry()],
      ...overrides,
    }) as unknown as TrainingRosterLockEntity;

  // Simulates a real transaction: writes issued inside the callback only
  // count as committed if the callback resolves. If it throws, the
  // counter stays put — which lets the atomicity regression test assert
  // "team A's write was rolled back".
  const makeDataSource = () => {
    let committedWrites = 0;
    const pendingWrites: unknown[] = [];
    const txSave = jest.fn((x: any) => {
      pendingWrites.push(x);
      return x;
    });
    const txCreate = jest.fn((x: any) => x);
    const txUpdate = jest.fn((x: any) => x);
    const txFindOne = jest.fn();
    const txInsertQuery = {
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ identifiers: [{ id: 'tu-1' }] }),
    };
    const txCreateQueryBuilder = jest.fn(() => txInsertQuery);

    const txConfigInsertExecute = jest
      .fn()
      .mockResolvedValue({ identifiers: [{ key: 'training_settled_week:1:1' }] });
    const txConfigInsertQuery = {
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: txConfigInsertExecute,
    };
    const txConfigCreateQueryBuilder = jest.fn(() => txConfigInsertQuery);

    const txManager = {
      getRepository: jest.fn().mockImplementation((Entity: any) => {
        const name = Entity?.name;
        if (name === 'PlayerEntity') {
          return { find: mockPlayerRepo.find, save: txSave };
        }
        if (name === 'TeamEntity') {
          return { find: mockTeamRepo.find };
        }
        if (name === 'TrainingRosterLockEntity') {
          return { findOne: mockLockRepo.findOne };
        }
        if (name === 'SystemConfigEntity') {
          return { createQueryBuilder: txConfigCreateQueryBuilder };
        }
        if (name === 'TrainingUpdateEntity') {
          return {
            save: txSave,
            create: txCreate,
            findOne: txFindOne,
            update: txUpdate,
            createQueryBuilder: txCreateQueryBuilder,
          };
        }
        return { save: txSave, create: txCreate, findOne: txFindOne };
      }),
    };
    return {
      transaction: jest.fn(async (cb: any) => {
        pendingWrites.length = 0;
        try {
          const out = await cb(txManager);
          committedWrites += pendingWrites.length;
          return out;
        } catch (err) {
          // rollback: `pendingWrites` is discarded on the next call.
          pendingWrites.length = 0;
          throw err;
        }
      }),
      _committedWrites: () => committedWrites,
      _txManager: txManager,
      _txSave: txSave,
      _txCreate: txCreate,
      _txFindOne: txFindOne,
      _txUpdate: txUpdate,
      _txInsertExecute: txInsertQuery.execute,
      _txInsertQuery: txInsertQuery,
      _txConfigInsertExecute: txConfigInsertExecute,
    };
  };

  beforeEach(async () => {
    dataSource = makeDataSource() as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TrainingProcessor,
        LOGGER_SERVICE_PROVIDER,
        { provide: getRepositoryToken(TeamEntity), useValue: mockTeamRepo },
        { provide: getRepositoryToken(PlayerEntity), useValue: mockPlayerRepo },
        {
          provide: getRepositoryToken(TrainingUpdateEntity),
          useValue: mockTrainingUpdateRepo,
        },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    processor = module.get<TrainingProcessor>(TrainingProcessor);
    teamRepo = module.get(getRepositoryToken(TeamEntity));
    playerRepo = module.get(getRepositoryToken(PlayerEntity));

    jest.clearAllMocks();
    // `clearAllMocks` does NOT drain the `mockResolvedValueOnce` queues,
    // so reset each mock explicitly and re-seed defaults.
    for (const m of [mockTeamRepo, mockPlayerRepo, mockLockRepo]) {
      for (const fn of Object.values(m)) {
        fn.mockReset();
      }
    }
    const fresh = makeDataSource();
    Object.assign(dataSource, fresh);

    mockTeamRepo.find.mockResolvedValue([]);
    mockPlayerRepo.find.mockResolvedValue([]);
    mockLockRepo.findOne.mockResolvedValue(buildLock());
  });

  it('opens ONE transaction for the tick and saves dirty players in one batched call', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    const players = [
      buildPlayer({ id: 1, name: 'A' }),
      buildPlayer({ id: 2, name: 'B' }),
    ];
    mockPlayerRepo.find.mockResolvedValueOnce(players);
    mockLockRepo.findOne.mockResolvedValueOnce(
      buildLock({ entries: [buildEntry({ playerId: 1 })] }),
    );

    const result = await processor.process({ id: 'job-1' } as any);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    const playerSaveCall = (dataSource as any)._txSave.mock.calls.find(
      (c: any[]) => Array.isArray(c[0]) && c[0].length === 2,
    );
    expect(playerSaveCall).toBeDefined();
    expect(result.teamsProcessed).toBe(1);
    expect(result.playersProcessed).toBe(2);
  });

  it('skips bot teams entirely (no player writes)', async () => {
    mockTeamRepo.find.mockResolvedValueOnce([
      buildTeam({ id: 'bot' as Uuid, isBot: true }),
      buildTeam({ id: 'bot2' as Uuid, isBot: true }),
    ]);

    const result = await processor.process({ id: 'job-2' } as any);

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(dataSource._txSave).not.toHaveBeenCalled();
    expect(result.teamsProcessed).toBe(2);
    expect(result.playersProcessed).toBe(0);
  });

  it('skips skill training without a roster lock but still runs stamina and form', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    mockLockRepo.findOne.mockResolvedValueOnce(null);
    const player = buildPlayer({ id: 1 });
    mockPlayerRepo.find.mockResolvedValueOnce([player]);

    const result = await processor.process({ id: 'job-nolock' } as any);

    expect(result.playersProcessed).toBe(1);
    expect(mockPlayerRepo.find).toHaveBeenCalled();
    // No lock means no coach entries, so the passing skill must not move.
    expect((player.currentSkills.technical as any).passing).toBe(8);
    // Stamina/form are part of the weekly cycle and must still run.
    expect(player.stamina).not.toBe(2.99);
    expect(dataSource._txSave).toHaveBeenCalled();
  });

  it('updates form only for the selected subset and stamps the game week', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    mockLockRepo.findOne.mockResolvedValueOnce(buildLock({ entries: [] }));
    const players = Array.from({ length: 6 }, (_, index) =>
      buildPlayer({ id: index + 1, name: `P${index + 1}` }),
    );
    mockPlayerRepo.find.mockResolvedValueOnce(players);

    await processor.process({ id: 'job-form' } as any);

    // round(6 / 3) === 2 selected players, regardless of the random draw.
    const stamped = players.filter((p) => p.formLastChangedSeason > 0);
    expect(stamped).toHaveLength(2);
    for (const player of stamped) {
      expect(player.form).toBeGreaterThanOrEqual(1);
      expect(player.form).toBeLessThanOrEqual(5.99);
      expect(player.formLastChangedWeek).toBeGreaterThanOrEqual(0);
    }
  });

  it('does not write a training update when the team has no userId', async () => {
    const team = buildTeam({ userId: null });
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    mockPlayerRepo.find.mockResolvedValueOnce([buildPlayer({ id: 1 })]);

    await processor.process({ id: 'job-3' } as any);

    const trainingUpdateWrites = (dataSource as any)._txSave.mock.calls.filter(
      (c: any[]) => !Array.isArray(c[0]),
    );
    expect(trainingUpdateWrites).toHaveLength(0);
  });

  it('writes a training update inside the transaction when the team has a userId', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    mockPlayerRepo.find.mockResolvedValueOnce([
      buildPlayer({ id: 1, form: 2.0 }),
    ]);
    mockLockRepo.findOne.mockResolvedValueOnce(
      buildLock({ staminaIntensity: 0.5 }),
    );

    await processor.process({ id: 'job-4' } as any);

    expect(dataSource._txInsertQuery.insert).toHaveBeenCalled();
    expect(dataSource._txInsertQuery.into).toHaveBeenCalledWith(
      TrainingUpdateEntity,
    );
    expect(dataSource._txInsertQuery.values).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: team.id }),
    );
    expect(dataSource._txInsertExecute).toHaveBeenCalled();
    expect(dataSource._txUpdate).not.toHaveBeenCalled();
  });

  it('falls back to UPDATE when the training update row already exists', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    mockPlayerRepo.find.mockResolvedValueOnce([
      buildPlayer({ id: 1, form: 2.0 }),
    ]);
    mockLockRepo.findOne.mockResolvedValueOnce(
      buildLock({ staminaIntensity: 0.5 }),
    );
    dataSource._txInsertExecute.mockResolvedValueOnce({ identifiers: [] });

    await processor.process({ id: 'job-5' } as any);

    expect(dataSource._txUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: team.id }),
      expect.objectContaining({ playerUpdates: expect.any(Array) }),
    );
  });

  it('REGRESSION: one transaction, so a mid-tick failure rolls back everything', async () => {
    const teamA = buildTeam({ id: 'team-a' as Uuid });
    const teamB = buildTeam({ id: 'team-b' as Uuid });
    mockTeamRepo.find.mockResolvedValueOnce([teamA, teamB]);
    mockLockRepo.findOne
      .mockResolvedValueOnce(
        buildLock({ teamId: 'team-a', entries: [buildEntry({ playerId: 1 })] }),
      )
      .mockResolvedValueOnce(
        buildLock({ teamId: 'team-b', entries: [buildEntry({ playerId: 2 })] }),
      );
    mockPlayerRepo.find
      .mockResolvedValueOnce([buildPlayer({ id: 1 })])
      .mockRejectedValueOnce(new Error('boom'));

    await expect(
      processor.process({ id: 'job-atomic' } as any),
    ).rejects.toThrow('boom');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(dataSource._txSave).toHaveBeenCalled();
    expect(dataSource._committedWrites()).toBe(0);
  });

  it('routes every read through the transaction manager', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    mockPlayerRepo.find.mockResolvedValueOnce([buildPlayer({ id: 1 })]);

    await processor.process({ id: 'job-mgr' } as any);

    const requested = dataSource._txManager.getRepository.mock.calls.map(
      (c: any[]) => c[0]?.name,
    );
    expect(requested).toEqual(
      expect.arrayContaining([
        'TeamEntity',
        'TrainingRosterLockEntity',
        'PlayerEntity',
      ]),
    );
  });

  it('applies every locked clock entry (legacy multi-entry lock)', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    mockLockRepo.findOne.mockResolvedValueOnce(
      buildLock({
        entries: [
          buildEntry({
            coachId: 'coach-phys',
            coachLevel: 4,
            trainingCategory: 'physical',
            trainedSkill: 'pace',
          }),
          buildEntry({
            coachId: 'coach-tech',
            coachLevel: 4,
            trainingCategory: 'technical',
            trainedSkill: 'passing',
          }),
        ],
      }),
    );
    const player = buildPlayer({ id: 1, name: 'Multi' });
    mockPlayerRepo.find.mockResolvedValueOnce([player]);

    await processor.process({ id: 'job-multi' } as any);

    expect(player.currentSkills.physical.pace).toBeGreaterThan(8);
    expect((player.currentSkills.technical as any).passing).toBeGreaterThan(8);
  });

  it('only trains players present in the locked roster', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    mockLockRepo.findOne.mockResolvedValueOnce(
      buildLock({ entries: [buildEntry({ playerId: 1 })] }),
    );
    const p1 = buildPlayer({ id: 1 });
    const p2 = buildPlayer({ id: 2 });
    mockPlayerRepo.find.mockResolvedValueOnce([p1, p2]);

    await processor.process({ id: 'job-locked-roster' } as any);

    expect((p1.currentSkills.technical as any).passing).toBeGreaterThan(8);
    expect((p2.currentSkills.technical as any).passing).toBe(8);
  });

  it('skips specialized training for severely injured players but still updates stamina', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    const player = buildPlayer({
      id: 1,
      name: 'Injured',
      injuryState: 'severe',
    });
    mockPlayerRepo.find.mockResolvedValueOnce([player]);

    await processor.process({ id: 'job-injured' } as any);

    // The coach's passing session is skipped...
    expect((player.currentSkills.technical as any).passing).toBe(8);
    // ...but stamina is still recalculated.
    expect(player.stamina).not.toBe(2.99);
  });

  it('applies specialized training for minor injuries', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    const player = buildPlayer({ id: 1, name: 'Banged', injuryState: 'minor' });
    mockPlayerRepo.find.mockResolvedValueOnce([player]);

    await processor.process({ id: 'job-minor' } as any);

    expect((player.currentSkills.technical as any).passing).toBeGreaterThan(8);
  });

  it('uses the appearance exposure: 0 minutes trains less than 180 minutes', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    const players = [
      buildPlayer({ id: 1, recentMatchMinutes: 0 }),
      buildPlayer({ id: 2, recentMatchMinutes: 180 }),
    ];
    mockPlayerRepo.find.mockResolvedValueOnce(players);
    mockLockRepo.findOne.mockResolvedValueOnce(
      buildLock({
        entries: [
          buildEntry({ playerId: 1, trainedSkill: 'passing' }),
          buildEntry({ playerId: 2, trainedSkill: 'passing' }),
        ],
      }),
    );

    await processor.process({ id: 'job-exposure' } as any);

    const p1Passing = (players[0].currentSkills.technical as any).passing;
    const p2Passing = (players[1].currentSkills.technical as any).passing;
    expect(p2Passing).toBeGreaterThan(p1Passing);
    expect(players[0].recentMatchMinutes).toBe(0);
    expect(players[1].recentMatchMinutes).toBe(0);
  });

  it('prefers job.data.{season, week} over wall-clock time', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    mockPlayerRepo.find.mockResolvedValueOnce([buildPlayer({ id: 1 })]);
    mockLockRepo.findOne.mockResolvedValueOnce(
      buildLock({ season: 3, week: 7 }),
    );

    await processor.process({
      id: 'job-explicit-week',
      data: { season: 3, week: 7 },
    } as any);

    expect(mockLockRepo.findOne).toHaveBeenCalledWith({
      where: { teamId: team.id, season: 3, week: 7 },
    });
  });

  it('skips duplicate settlement when weekly checkpoint already exists', async () => {
    (dataSource as any)._txConfigInsertExecute.mockResolvedValueOnce({
      identifiers: [],
    });
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);

    const result = await processor.process({
      id: 'job-dup',
      data: { season: 2, week: 4 },
    } as any);

    expect(result.teamsProcessed).toBe(0);
    expect(result.playersProcessed).toBe(0);
    expect(mockTeamRepo.find).not.toHaveBeenCalled();
    expect(dataSource._txSave).not.toHaveBeenCalled();
  });

  it('merges Friday changes into an existing Monday decline TrainingUpdate row', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    // stamina 3.30 (tier 4) + net gain at intensity 0.5 crosses 3.35 -> tier 5
    mockPlayerRepo.find.mockResolvedValueOnce([
      buildPlayer({ id: 1, name: 'Vet', stamina: 3.3, form: 2.0 }),
    ]);
    mockLockRepo.findOne.mockResolvedValueOnce(
      buildLock({ staminaIntensity: 0.5, entries: [buildEntry({ playerId: 1 })] }),
    );
    dataSource._txFindOne.mockResolvedValueOnce({
      teamId: team.id,
      season: 2,
      week: 5,
      playerUpdates: [
        {
          playerId: 1,
          playerName: 'Vet',
          changes: [{ field: 'skill:pace', oldValue: 15, newValue: 14 }],
        },
      ],
    });

    await processor.process({
      id: 'job-merge',
      data: { season: 2, week: 5 },
    } as any);

    expect(dataSource._txUpdate).toHaveBeenCalledTimes(1);
    const updatedPayload = dataSource._txUpdate.mock.calls[0][1].playerUpdates;
    expect(updatedPayload).toHaveLength(1);
    expect(updatedPayload[0].changes).toEqual(
      expect.arrayContaining([
        { field: 'skill:pace', oldValue: 15, newValue: 14 },
        { field: 'stamina', oldValue: 4, newValue: 5 },
      ]),
    );
  });

  it('does not count an all-maxed player as trained when stamina is unchanged', async () => {
    const team = buildTeam();
    mockTeamRepo.find.mockResolvedValueOnce([team]);
    // Stamina already at age ceiling (5.99 at age 17) with high intensity -> no stamina delta
    // All technical skills already at potential -> 0 TP spent
    const maxedPlayer = buildPlayer({
      id: 1,
      fractionalAge: 17,
      stamina: 5.99,
      recentMatchMinutes: 0,
      currentSkills: {
        physical: { pace: 17, strength: 17 },
        technical: { finishing: 17, passing: 17, dribbling: 17, defending: 17 },
        mental: { positioning: 17, composure: 17 },
        setPieces: { freeKicks: 17, penalties: 17 },
      },
    });
    mockPlayerRepo.find.mockResolvedValueOnce([maxedPlayer]);
    mockLockRepo.findOne.mockResolvedValueOnce(
      buildLock({
        staminaIntensity: 0.8,
        entries: [buildEntry({ playerId: 1, trainedSkill: 'passing' })],
      }),
    );

    const result = await processor.process({ id: 'job-maxed' } as any);

    expect(result.playersTrained).toBe(0);
    expect(maxedPlayer.stamina).toBe(5.99);
  });
});

describe('mergePlayerTrainingChanges', () => {
  it('collapses net-zero field changes and keeps distinct changes across passes', () => {
    const monday = [
      {
        playerId: 1,
        playerName: 'Old Pro',
        changes: [
          { field: 'skill:pace', oldValue: 15, newValue: 14 },
          { field: 'skill:passing', oldValue: 13, newValue: 12 },
        ],
      },
    ];
    const friday = [
      {
        playerId: 1,
        playerName: 'Old Pro',
        changes: [
          { field: 'skill:passing', oldValue: 12, newValue: 13 },
          { field: 'stamina', oldValue: 3, newValue: 4 },
        ],
      },
    ];

    const merged = mergePlayerTrainingChanges(monday, friday);
    expect(merged).toEqual([
      {
        playerId: 1,
        playerName: 'Old Pro',
        changes: [
          { field: 'skill:pace', oldValue: 15, newValue: 14 },
          { field: 'stamina', oldValue: 3, newValue: 4 },
        ],
      },
    ]);
  });
});

describe('isReportableConditionChange', () => {
  it('hides sub-tier drift inside the same 1-8 stamina band (4.1 -> 4.3)', () => {
    expect(isReportableConditionChange(4.1, 4.3, 'stamina')).toBe(false);
  });

  it('reports crossing a 1-8 stamina tier boundary (3.30 -> 3.40)', () => {
    expect(isReportableConditionChange(3.3, 3.4, 'stamina')).toBe(true);
    expect(isReportableConditionChange(4.6, 4.7, 'stamina')).toBe(true);
  });

  it('reports crossing a 1-8 form tier boundary and hides sub-tier drift', () => {
    expect(isReportableConditionChange(3.0, 3.4, 'form')).toBe(false);
    expect(isReportableConditionChange(3.45, 3.55, 'form')).toBe(true);
    expect(isReportableConditionChange(5.15, 5.25, 'form')).toBe(true);
  });
});

import {
  PlayerEntity,
  StaffEntity,
  StaffRole,
  TeamEntity,
} from '@goalxi/database';
import { LOGGER_SERVICE } from '@goalxi/logger';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CronLockService } from '../common/cron-lock/cron-lock.service';
import { MoraleDailyService } from './morale-daily.service';

function makePlayer(id: number, teamId: string, isGk: boolean, skill = 12) {
  return {
    id,
    teamId,
    isGoalkeeper: isGk,
    experience: 0,
    form: 3.0,
    currentSkills: {
      physical: { pace: skill, strength: skill },
      technical: isGk
        ? { reflexes: skill, handling: skill, aerial: skill }
        : {
            finishing: skill,
            passing: skill,
            dribbling: skill,
            defending: skill,
          },
      mental: { positioning: skill, composure: skill },
      setPieces: { freeKicks: skill, penalties: skill },
    },
  };
}

describe('MoraleDailyService', () => {
  let service: MoraleDailyService;
  let teamRepo: { find: jest.Mock; update: jest.Mock };
  let playerRepo: { find: jest.Mock };
  let staffRepo: { find: jest.Mock };

  beforeEach(async () => {
    process.env.GAME_START_DATE = '2020-01-06T00:00:00Z';

    teamRepo = {
      find: jest.fn().mockResolvedValue([]),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    playerRepo = { find: jest.fn().mockResolvedValue([]) };
    staffRepo = { find: jest.fn().mockResolvedValue([]) };

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        MoraleDailyService,
        {
          provide: LOGGER_SERVICE,
          useValue: {
            log: jest.fn(),
            debug: jest.fn(),
            info: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
          },
        },
        {
          provide: CronLockService,
          useValue: {
            run: jest.fn(async (_k, fn) => ({
              acquired: true,
              result: await fn(),
            })),
          },
        },
        { provide: getRepositoryToken(TeamEntity), useValue: teamRepo },
        { provide: getRepositoryToken(PlayerEntity), useValue: playerRepo },
        { provide: getRepositoryToken(StaffEntity), useValue: staffRepo },
      ],
    }).compile();

    service = moduleRef.get(MoraleDailyService);
  });

  afterEach(() => {
    delete process.env.GAME_START_DATE;
  });

  it('skips daily morale & weekly power refresh before GAME_START_DATE', async () => {
    process.env.GAME_START_DATE = '2099-01-05T00:00:00Z';
    const moduleRef = await Test.createTestingModule({
      providers: [
        MoraleDailyService,
        {
          provide: LOGGER_SERVICE,
          useValue: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
        },
        {
          provide: CronLockService,
          useValue: {
            run: jest.fn(async (_k, fn) => ({
              acquired: true,
              result: await fn(),
            })),
          },
        },
        { provide: getRepositoryToken(TeamEntity), useValue: teamRepo },
        { provide: getRepositoryToken(PlayerEntity), useValue: playerRepo },
        { provide: getRepositoryToken(StaffEntity), useValue: staffRepo },
      ],
    }).compile();
    const futureService = moduleRef.get(MoraleDailyService);

    expect(await futureService.processDailyMorale()).toEqual({
      teamsProcessed: 0,
      moraleUpdated: 0,
    });
    expect(await futureService.processWeeklyPowerRating()).toEqual({
      teamsProcessed: 0,
      powerUpdated: 0,
    });
    expect(teamRepo.find).not.toHaveBeenCalled();
  });

  it('applies PSYCHOLOGY_EXPERT on daily morale reversion and skips BOT teams without touching rosterPower', async () => {
    teamRepo.find.mockResolvedValue([
      { id: 'high-lv0', isBot: false, morale: 9.5, rosterPower: 400 },
      { id: 'high-lv5', isBot: false, morale: 9.5, rosterPower: 400 },
      { id: 'low-lv0', isBot: false, morale: 2.0, rosterPower: 400 },
      { id: 'low-lv5', isBot: false, morale: 2.0, rosterPower: 400 },
      { id: 'bot-1', isBot: true, morale: 5.5, rosterPower: 400 },
    ]);
    staffRepo.find.mockResolvedValue([
      {
        teamId: 'high-lv5',
        role: StaffRole.PSYCHOLOGY_EXPERT,
        level: 5,
        isActive: true,
      },
      {
        teamId: 'low-lv5',
        role: StaffRole.PSYCHOLOGY_EXPERT,
        level: 5,
        isActive: true,
      },
    ]);

    const res = await service.processDailyMorale();
    expect(res.teamsProcessed).toBe(5);
    expect(res.moraleUpdated).toBe(4);
    expect(playerRepo.find).not.toHaveBeenCalled();

    const updatesById = new Map<string, Partial<TeamEntity>>();
    for (const call of teamRepo.update.mock.calls) {
      updatesById.set(call[0].id, call[1]);
    }

    expect(updatesById.get('high-lv5')!.morale!).toBeGreaterThan(
      updatesById.get('high-lv0')!.morale!,
    );
    expect(updatesById.get('low-lv5')!.morale!).toBeGreaterThan(
      updatesById.get('low-lv0')!.morale!,
    );
    expect(updatesById.has('bot-1')).toBe(false);
  });

  it('refreshes rosterPower on the 0–1,000+ scale during weekly power refresh', async () => {
    teamRepo.find.mockResolvedValue([
      { id: 'team-1', isBot: false, morale: 5.5, rosterPower: 400 },
    ]);
    playerRepo.find.mockResolvedValue([
      makePlayer(1, 'team-1', true, 12),
      ...Array.from({ length: 10 }, (_, i) =>
        makePlayer(i + 2, 'team-1', false, 12),
      ),
    ]);

    const res = await service.processWeeklyPowerRating();
    expect(res).toEqual({ teamsProcessed: 1, powerUpdated: 1 });
    const nextPower = teamRepo.update.mock.calls[0][1].rosterPower;
    expect(nextPower).toBeGreaterThan(550);
    expect(nextPower).toBeLessThan(700);
  });

  it('backfills only teams stuck at legacy/default placeholder values (<=40 or 400)', async () => {
    teamRepo.find.mockResolvedValue([
      { id: 'legacy-40', rosterPower: 40 },
      { id: 'default-400', rosterPower: 400 },
      { id: 'already-set', rosterPower: 512 },
    ]);
    playerRepo.find.mockResolvedValue([
      makePlayer(1, 'legacy-40', true, 12),
      ...Array.from({ length: 10 }, (_, i) =>
        makePlayer(i + 2, 'legacy-40', false, 12),
      ),
      makePlayer(21, 'default-400', true, 10),
      ...Array.from({ length: 10 }, (_, i) =>
        makePlayer(i + 22, 'default-400', false, 10),
      ),
    ]);

    const updated = await service.backfillUninitializedRosterPower();
    expect(updated).toBe(2);
    const updatedIds = teamRepo.update.mock.calls.map((c) => c[0].id);
    expect(updatedIds).toEqual(['legacy-40', 'default-400']);
  });
});

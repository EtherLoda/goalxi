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

  it('skips before GAME_START_DATE', async () => {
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

    const res = await futureService.processDailyMoraleAndPower();
    expect(res).toEqual({
      teamsProcessed: 0,
      moraleUpdated: 0,
      powerUpdated: 0,
    });
    expect(teamRepo.find).not.toHaveBeenCalled();
  });

  it('applies PSYCHOLOGY_EXPERT to slow high-morale decay and speed low-morale recovery, while skipping BOT teams', async () => {
    teamRepo.find.mockResolvedValue([
      { id: 'high-lv0', isBot: false, morale: 9.5, rosterPower: 40 },
      { id: 'high-lv5', isBot: false, morale: 9.5, rosterPower: 40 },
      { id: 'low-lv0', isBot: false, morale: 2.0, rosterPower: 40 },
      { id: 'low-lv5', isBot: false, morale: 2.0, rosterPower: 40 },
      { id: 'bot-1', isBot: true, morale: 5.5, rosterPower: 40 },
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

    const res = await service.processDailyMoraleAndPower();
    expect(res.teamsProcessed).toBe(5);
    expect(res.moraleUpdated).toBe(4);

    const updatesById = new Map<string, Partial<TeamEntity>>();
    for (const call of teamRepo.update.mock.calls) {
      updatesById.set(call[0].id, call[1]);
    }

    // Lv5 psychologist retains higher morale above 5.50 than Lv0
    expect(updatesById.get('high-lv5')!.morale!).toBeGreaterThan(
      updatesById.get('high-lv0')!.morale!,
    );
    expect(updatesById.get('high-lv5')!.morale!).toBeLessThan(9.5);

    // Lv5 psychologist recovers faster below 5.50 than Lv0
    expect(updatesById.get('low-lv5')!.morale!).toBeGreaterThan(
      updatesById.get('low-lv0')!.morale!,
    );
    expect(updatesById.get('low-lv5')!.morale!).toBeGreaterThan(2.0);

    // BOT team morale untouched
    expect(updatesById.has('bot-1')).toBe(false);
  });
});

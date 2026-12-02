import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { TrainingRosterLockSchedulerService } from './training-roster-lock.scheduler';
import { CronLockService } from '../common/cron-lock/cron-lock.service';
import { LOGGER_SERVICE_PROVIDER } from '../test-utils/test-logger';
import {
  CoachPlayerAssignmentEntity,
  PlayerEntity,
  StaffEntity,
  TeamEntity,
  TrainingRosterLockEntity,
} from '@goalxi/database';

describe('TrainingRosterLockSchedulerService', () => {
  let scheduler: TrainingRosterLockSchedulerService;
  let lockValues: jest.Mock;

  const teamRepo = { find: jest.fn() };
  const staffRepo = { find: jest.fn() };
  const assignmentRepo = { find: jest.fn() };
  const playerRepo = { find: jest.fn() };
  const lockRepo = {
    createQueryBuilder: jest.fn(),
  };

  const txManager = {
    getRepository: jest.fn().mockImplementation((Entity: any) => {
      if (Entity === TeamEntity) return teamRepo;
      if (Entity === StaffEntity) return staffRepo;
      if (Entity === CoachPlayerAssignmentEntity) return assignmentRepo;
      if (Entity === PlayerEntity) return playerRepo;
      if (Entity === TrainingRosterLockEntity) return lockRepo;
      return {};
    }),
  };

  const dataSource = {
    transaction: jest.fn(async (cb: any) => cb(txManager)),
  };

  const cronLock = {
    run: jest.fn(async (_name: string, handler: () => Promise<unknown>) => ({
      executed: true,
      result: await handler(),
    })),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    lockValues = jest.fn().mockReturnThis();
    const insertBuilder = {
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: lockValues,
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ identifiers: [{ id: 'lock-1' }] }),
    };
    lockRepo.createQueryBuilder.mockReturnValue(insertBuilder);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TrainingRosterLockSchedulerService,
        LOGGER_SERVICE_PROVIDER,
        { provide: DataSource, useValue: dataSource },
        { provide: CronLockService, useValue: cronLock },
      ],
    }).compile();

    scheduler = module.get(TrainingRosterLockSchedulerService);
  });

  it('snapshots every non-bot team, including an empty roster', async () => {
    const teamA = {
      id: 'team-a',
      isBot: false,
      staminaTrainingIntensity: 0.1,
    } as TeamEntity;
    const teamB = {
      id: 'team-b',
      isBot: false,
      staminaTrainingIntensity: 0.4,
    } as TeamEntity;
    teamRepo.find.mockResolvedValue([teamA, teamB]);

    staffRepo.find.mockImplementation(async ({ where }: any) => {
      if (where.teamId === 'team-a') {
        return [
          {
            id: 'fitness-1',
            teamId: 'team-a',
            name: 'Fitness',
            role: 'fitness_coach',
            level: 3,
            isActive: true,
            trainedSkill: null,
          },
          {
            id: 'tech-1',
            teamId: 'team-a',
            name: 'Tech',
            role: 'technical_coach',
            level: 4,
            isActive: true,
            trainedSkill: 'passing',
          },
        ];
      }
      return [];
    });
    assignmentRepo.find.mockResolvedValue([
      {
        coachId: 'tech-1',
        playerId: 7,
        trainingCategory: 'technical',
      },
      {
        coachId: 'tech-1',
        playerId: 99, // transferred out — must be excluded from lock snapshot
        trainingCategory: 'technical',
      },
    ]);
    playerRepo.find.mockResolvedValue([{ id: 7 }]);

    await scheduler.lockRosters();

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(staffRepo.find).toHaveBeenCalledWith({
      where: { teamId: 'team-a', isActive: true },
    });
    expect(staffRepo.find).toHaveBeenCalledWith({
      where: { teamId: 'team-b', isActive: true },
    });

    const valuesA = lockValues.mock.calls[0][0];
    expect(valuesA).toMatchObject({
      teamId: 'team-a',
      staminaIntensity: 0.1,
      fitnessCoachBonus: 1.15,
      entries: [
        {
          playerId: 7,
          coachId: 'tech-1',
          coachName: 'Tech',
          coachLevel: 4,
          trainingCategory: 'technical',
          trainedSkill: 'passing',
        },
      ],
    });

    const valuesB = lockValues.mock.calls[1][0];
    expect(valuesB).toMatchObject({
      teamId: 'team-b',
      staminaIntensity: 0.4,
      entries: [],
      fitnessCoachBonus: 1,
    });
  });

  it('keeps the first lock when a retry inserts nothing', async () => {
    teamRepo.find.mockResolvedValue([
      {
        id: 'team-a',
        isBot: false,
        staminaTrainingIntensity: 0.1,
      } as TeamEntity,
    ]);
    staffRepo.find.mockResolvedValue([]);
    lockRepo.createQueryBuilder.mockReturnValue({
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ identifiers: [] }),
    });

    await expect(scheduler.lockRosters()).resolves.toBeUndefined();
  });
});

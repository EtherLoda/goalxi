import {
  CoachPlayerAssignmentEntity,
  PlayerEntity,
  StaffEntity,
  StaffLevel,
  StaffRole,
  TrainingRosterLockEntity,
  TrainingUpdateEntity,
} from '@goalxi/database';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TrainingService, nextRosterLockDeadline } from './training.service';

describe('TrainingService', () => {
  let service: TrainingService;
  let playerRepo: jest.Mocked<Repository<PlayerEntity>>;
  let staffRepo: jest.Mocked<Repository<StaffEntity>>;
  let assignmentRepo: jest.Mocked<Repository<CoachPlayerAssignmentEntity>>;

  const createPlayer = (overrides = {}): PlayerEntity =>
    ({
      id: 1,
      name: 'Test Player',
      teamId: 101,
      age: 20,
      fractionalAge: 20.5,
      isGoalkeeper: false,
      isYouth: false,
      currentSkills: {
        physical: { pace: 10, strength: 10 },
        technical: { finishing: 10, passing: 10, dribbling: 10, defending: 10 },
        mental: { positioning: 10, composure: 10 },
        setPieces: { freeKicks: 10, penalties: 10 },
      },
      potentialSkills: {
        physical: { pace: 17, strength: 17 },
        technical: { finishing: 17, passing: 17, dribbling: 17, defending: 17 },
        mental: { positioning: 17, composure: 17 },
        setPieces: { freeKicks: 17, penalties: 17 },
      },
      ...overrides,
    }) as unknown as PlayerEntity;

  const createStaff = (role: StaffRole, level: number): StaffEntity =>
    ({
      id: 10,
      teamId: 101,
      name: 'Test Staff',
      role,
      level: level as StaffLevel,
      salary: 1000,
      contractExpiry: new Date(),
      autoRenew: true,
      isActive: true,
    }) as unknown as StaffEntity;

  const createAssignment = (
    coachId: number,
    playerId: number,
  ): CoachPlayerAssignmentEntity =>
    ({
      id: 1,
      coachId,
      playerId,
      trainingCategory: 'technical',
      assignedAt: new Date(),
    }) as unknown as CoachPlayerAssignmentEntity;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TrainingService,
        {
          provide: getRepositoryToken(PlayerEntity),
          useValue: {
            find: jest.fn(),
            save: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(StaffEntity),
          useValue: {
            find: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(CoachPlayerAssignmentEntity),
          useValue: {
            find: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(TrainingUpdateEntity),
          useValue: {
            find: jest.fn(),
            save: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(TrainingRosterLockEntity),
          useValue: {
            findOne: jest.fn().mockResolvedValue(null),
          },
        },
      ],
    }).compile();

    service = module.get<TrainingService>(TrainingService);
    playerRepo = module.get(getRepositoryToken(PlayerEntity));
    staffRepo = module.get(getRepositoryToken(StaffEntity));
    assignmentRepo = module.get(
      getRepositoryToken(CoachPlayerAssignmentEntity),
    );
  });

  describe('getWeeklyTrainingPreview', () => {
    it('should return empty array when no players', async () => {
      staffRepo.find.mockResolvedValue([]);
      assignmentRepo.find.mockResolvedValue([]);
      playerRepo.find.mockResolvedValue([]);

      const result = await service.getWeeklyTrainingPreview(101, 0.1);

      expect(result).toEqual([]);
    });

    it('should return 0 weeklyPoints for unassigned players', async () => {
      staffRepo.find.mockResolvedValue([]);
      assignmentRepo.find.mockResolvedValue([]);
      playerRepo.find.mockResolvedValue([
        createPlayer({ id: 1, name: 'Player 1' }),
      ]);

      const result = await service.getWeeklyTrainingPreview(101, 0.2);

      expect(result).toHaveLength(1);
      expect(result[0].weeklyPoints).toBe(0);
      expect(result[0].assignedCoachId).toBeUndefined();
    });

    it('should calculate weeklyPoints for assigned players', async () => {
      const techCoach = createStaff(StaffRole.TECHNICAL_COACH, 5);
      staffRepo.find.mockResolvedValue([techCoach]);

      const assignment = createAssignment(techCoach.id, 1);
      assignmentRepo.find.mockResolvedValue([assignment]);

      const player = createPlayer({ id: 1, name: 'Test Player' });
      playerRepo.find.mockResolvedValue([player]);

      const result = await service.getWeeklyTrainingPreview(101, 0.2);

      expect(result).toHaveLength(1);
      expect(result[0].weeklyPoints).toBeGreaterThan(0);
      expect(result[0].assignedCoachId).toBe(techCoach.id);
      expect(result[0].assignedCoachName).toBe(techCoach.name);
    });

    it('quotes ETA at full attendance regardless of current minutes', async () => {
      const techCoach = createStaff(StaffRole.TECHNICAL_COACH, 5);
      techCoach.trainedSkill = 'passing';
      staffRepo.find.mockResolvedValue([techCoach]);
      assignmentRepo.find.mockResolvedValue([
        createAssignment(techCoach.id, 1),
      ]);

      playerRepo.find.mockResolvedValue([
        createPlayer({ id: 1, name: 'Low minutes', recentMatchMinutes: 0 }),
      ]);
      const lowMinutes = await service.getWeeklyTrainingPreview(101, 0.2);

      playerRepo.find.mockResolvedValue([
        createPlayer({ id: 1, name: 'Full minutes', recentMatchMinutes: 180 }),
      ]);
      const fullMinutes = await service.getWeeklyTrainingPreview(101, 0.2);

      expect(lowMinutes[0].trainedSkill).toBe('passing');
      expect(fullMinutes[0].trainedSkill).toBe('passing');
      expect(lowMinutes[0].weeksToNextLevel).toBeGreaterThan(0);
      expect(lowMinutes[0].weeksToNextLevel).toBe(
        fullMinutes[0].weeksToNextLevel,
      );
    });

    it('should skip youth players', async () => {
      staffRepo.find.mockResolvedValue([]);
      assignmentRepo.find.mockResolvedValue([]);
      playerRepo.find.mockResolvedValue([
        createPlayer({ id: 1, name: 'Adult', isYouth: false }),
        createPlayer({ id: 2, name: 'Youth', isYouth: true }),
      ]);

      const result = await service.getWeeklyTrainingPreview(101, 0.1);

      expect(result).toHaveLength(1);
      expect(result[0].playerName).toBe('Adult');
    });

    it('gives goalkeepers 100% exposure at 90 recent match minutes', async () => {
      const gkCoach = {
        ...createStaff(StaffRole.GOALKEEPER_COACH, StaffLevel.LEVEL_4),
        id: 21,
        name: 'GK Coach',
        trainedSkill: 'reflexes',
      } as StaffEntity;
      staffRepo.find.mockResolvedValue([gkCoach]);
      assignmentRepo.find.mockResolvedValue([createAssignment(gkCoach.id, 7)]);
      playerRepo.find.mockResolvedValue([
        createPlayer({
          id: 7,
          name: 'Keeper',
          isGoalkeeper: true,
          recentMatchMinutes: 90,
          currentSkills: {
            physical: { pace: 8, strength: 8 },
            technical: { reflexes: 10, handling: 10, aerial: 10 },
            mental: { positioning: 9, composure: 9 },
            setPieces: { freeKicks: 4, penalties: 4 },
          } as any,
          potentialSkills: {
            physical: { pace: 12, strength: 12 },
            technical: { reflexes: 16, handling: 15, aerial: 14 },
            mental: { positioning: 13, composure: 13 },
            setPieces: { freeKicks: 8, penalties: 8 },
          } as any,
        }),
      ]);

      const result = await service.getWeeklyTrainingPreview(101, 0.1);

      expect(result[0].exposure).toBeCloseTo(1.0, 5);
      expect(result[0].trainedSkill).toBe('reflexes');
      expect(result[0].weeksToNextLevel).toBeGreaterThan(0);
    });
  });

  describe('nextRosterLockDeadline', () => {
    it('returns the upcoming Friday 10:00 UTC from earlier in the week', () => {
      const wed = new Date('2026-11-25T15:00:00.000Z');
      expect(nextRosterLockDeadline(wed).toISOString()).toBe(
        '2026-11-27T10:00:00.000Z',
      );
    });

    it('returns today when called on Friday before 10:00 UTC', () => {
      const friMorning = new Date('2026-11-27T09:59:59.000Z');
      expect(nextRosterLockDeadline(friMorning).toISOString()).toBe(
        '2026-11-27T10:00:00.000Z',
      );
    });

    it('advances 7 days when called on Friday at or after 10:00 UTC', () => {
      const friAtLock = new Date('2026-11-27T10:00:00.000Z');
      expect(nextRosterLockDeadline(friAtLock).toISOString()).toBe(
        '2026-12-04T10:00:00.000Z',
      );
    });

    it('returns next Friday 10:00 UTC when called on Saturday', () => {
      const sat = new Date('2026-11-28T12:00:00.000Z');
      expect(nextRosterLockDeadline(sat).toISOString()).toBe(
        '2026-12-04T10:00:00.000Z',
      );
    });
  });
});

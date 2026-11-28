import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { StaffContractSchedulerService } from './staff-contract.scheduler';
import { CronLockService } from '../common/cron-lock/cron-lock.service';
import { LOGGER_SERVICE_PROVIDER } from '../test-utils/test-logger';
import {
  CoachPlayerAssignmentEntity,
  GAME_SETTINGS,
  StaffEntity,
  StaffLevel,
  StaffRole,
  TeamEntity,
} from '@goalxi/database';
import {
  NotificationService,
  NotificationType,
} from '../notification/notification.service';

describe('StaffContractSchedulerService', () => {
  let scheduler: StaffContractSchedulerService;
  const staffRepo = { find: jest.fn(), save: jest.fn() };
  const assignmentRepo = { delete: jest.fn() };
  const teamRepo = { find: jest.fn() };
  const notificationService = { create: jest.fn() };

  const txManager = {
    getRepository: jest.fn().mockImplementation((Entity: any) => {
      if (Entity === StaffEntity) return staffRepo;
      if (Entity === CoachPlayerAssignmentEntity) return assignmentRepo;
      return {};
    }),
  };

  const dataSource = {
    transaction: jest.fn(async (cb: any) => cb(txManager)),
    getRepository: jest.fn().mockImplementation((Entity: any) => {
      if (Entity === TeamEntity) return teamRepo;
      return {};
    }),
  };

  const cronLock = {
    run: jest.fn(async (_name: string, handler: () => Promise<unknown>) => ({
      executed: true,
      result: await handler(),
    })),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    staffRepo.save.mockImplementation(async (staff: StaffEntity) => staff);
    assignmentRepo.delete.mockResolvedValue({ affected: 1 });
    teamRepo.find.mockResolvedValue([]);
    notificationService.create.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StaffContractSchedulerService,
        LOGGER_SERVICE_PROVIDER,
        { provide: DataSource, useValue: dataSource },
        { provide: CronLockService, useValue: cronLock },
        { provide: NotificationService, useValue: notificationService },
      ],
    }).compile();

    scheduler = module.get(StaffContractSchedulerService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renews auto-renew staff and deactivates the rest', async () => {
    const now = new Date('2026-11-13T00:05:00.000Z');
    jest.useFakeTimers().setSystemTime(now);

    const renewing = {
      id: 'staff-renew',
      teamId: 'team-1',
      name: 'Coach Renew',
      role: StaffRole.STRENGTH_COACH,
      level: StaffLevel.LEVEL_2,
      autoRenew: true,
      isActive: true,
      salary: 2000,
      contractExpiry: new Date('2026-11-12T00:00:00.000Z'),
    } as StaffEntity;
    const leaving = {
      id: 'staff-exit',
      teamId: 'team-1',
      name: 'Scout Exit',
      role: StaffRole.YOUTH_SCOUT,
      level: StaffLevel.LEVEL_1,
      autoRenew: false,
      isActive: true,
      salary: 500,
      contractExpiry: new Date('2026-11-11T00:00:00.000Z'),
    } as StaffEntity;
    staffRepo.find.mockResolvedValue([renewing, leaving]);
    teamRepo.find.mockResolvedValue([{ id: 'team-1', userId: 'user-1' }]);

    const result = await scheduler.processExpiredContracts();

    expect(result).toEqual({ renewed: 1, deactivated: 1 });
    const expectedExpiry =
      now.getTime() + GAME_SETTINGS.SEASON_LENGTH_DAYS * 86_400_000;
    expect(renewing.contractExpiry.getTime()).toBe(expectedExpiry);
    expect(renewing.isActive).toBe(true);
    expect(leaving.isActive).toBe(false);
    expect(assignmentRepo.delete).toHaveBeenCalledWith({
      coachId: 'staff-exit',
    });
    expect(staffRepo.save).toHaveBeenCalledTimes(2);
    expect(notificationService.create).toHaveBeenCalledTimes(2);
    expect(notificationService.create).toHaveBeenNthCalledWith(
      1,
      'user-1',
      NotificationType.STAFF_RENEWED,
      'notification.staffRenewed',
      expect.objectContaining({
        staffId: 'staff-renew',
        staffName: 'Coach Renew',
        staffRole: StaffRole.STRENGTH_COACH,
        level: StaffLevel.LEVEL_2,
        salary: 2000,
        isAcademy: false,
      }),
    );
    expect(notificationService.create).toHaveBeenNthCalledWith(
      2,
      'user-1',
      NotificationType.STAFF_CONTRACT_EXPIRED,
      'notification.staffContractExpired',
      expect.objectContaining({
        staffId: 'staff-exit',
        staffName: 'Scout Exit',
        staffRole: StaffRole.YOUTH_SCOUT,
        level: StaffLevel.LEVEL_1,
        isAcademy: true,
      }),
    );
  });

  it('skips BOT teams and survives notification errors', async () => {
    const now = new Date('2026-11-13T00:05:00.000Z');
    jest.useFakeTimers().setSystemTime(now);

    staffRepo.find.mockResolvedValue([
      {
        id: 'bot-staff',
        teamId: 'team-bot',
        name: 'Bot Coach',
        role: StaffRole.FITNESS_COACH,
        level: StaffLevel.LEVEL_1,
        autoRenew: true,
        isActive: true,
        salary: 500,
        contractExpiry: new Date('2026-11-12T00:00:00.000Z'),
      } as StaffEntity,
      {
        id: 'human-staff',
        teamId: 'team-human',
        name: 'Human Coach',
        role: StaffRole.FITNESS_COACH,
        level: StaffLevel.LEVEL_1,
        autoRenew: false,
        isActive: true,
        salary: 500,
        contractExpiry: new Date('2026-11-12T00:00:00.000Z'),
      } as StaffEntity,
    ]);
    teamRepo.find.mockResolvedValue([
      { id: 'team-bot', userId: null },
      { id: 'team-human', userId: 'user-human' },
    ]);
    notificationService.create.mockRejectedValue(new Error('redis down'));

    await expect(scheduler.processExpiredContracts()).resolves.toEqual({
      renewed: 1,
      deactivated: 1,
    });
    expect(notificationService.create).toHaveBeenCalledTimes(1);
    expect(notificationService.create).toHaveBeenCalledWith(
      'user-human',
      NotificationType.STAFF_CONTRACT_EXPIRED,
      'notification.staffContractExpired',
      expect.objectContaining({ staffId: 'human-staff' }),
    );
  });

  it('does nothing when no contract has expired', async () => {
    staffRepo.find.mockResolvedValue([]);

    const result = await scheduler.processExpiredContracts();

    expect(result).toEqual({ renewed: 0, deactivated: 0 });
    expect(staffRepo.save).not.toHaveBeenCalled();
    expect(assignmentRepo.delete).not.toHaveBeenCalled();
  });
});

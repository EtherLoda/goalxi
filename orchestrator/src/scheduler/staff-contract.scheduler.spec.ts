import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { StaffContractSchedulerService } from './staff-contract.scheduler';
import { CronLockService } from '../common/cron-lock/cron-lock.service';
import { LOGGER_SERVICE_PROVIDER } from '../test-utils/test-logger';
import {
  CoachPlayerAssignmentEntity,
  GAME_SETTINGS,
  StaffEntity,
} from '@goalxi/database';

describe('StaffContractSchedulerService', () => {
  let scheduler: StaffContractSchedulerService;
  const staffRepo = { find: jest.fn(), save: jest.fn() };
  const assignmentRepo = { delete: jest.fn() };

  const txManager = {
    getRepository: jest.fn().mockImplementation((Entity: any) => {
      if (Entity === StaffEntity) return staffRepo;
      if (Entity === CoachPlayerAssignmentEntity) return assignmentRepo;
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
    staffRepo.save.mockImplementation(async (staff: StaffEntity) => staff);
    assignmentRepo.delete.mockResolvedValue({ affected: 1 });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StaffContractSchedulerService,
        LOGGER_SERVICE_PROVIDER,
        { provide: DataSource, useValue: dataSource },
        { provide: CronLockService, useValue: cronLock },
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
      autoRenew: true,
      isActive: true,
      salary: 2000,
      contractExpiry: new Date('2026-11-12T00:00:00.000Z'),
    } as StaffEntity;
    const leaving = {
      id: 'staff-exit',
      autoRenew: false,
      isActive: true,
      salary: 500,
      contractExpiry: new Date('2026-11-11T00:00:00.000Z'),
    } as StaffEntity;
    staffRepo.find.mockResolvedValue([renewing, leaving]);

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
  });

  it('does nothing when no contract has expired', async () => {
    staffRepo.find.mockResolvedValue([]);

    const result = await scheduler.processExpiredContracts();

    expect(result).toEqual({ renewed: 0, deactivated: 0 });
    expect(staffRepo.save).not.toHaveBeenCalled();
    expect(assignmentRepo.delete).not.toHaveBeenCalled();
  });
});

import { StaffEntity, StaffLevel, StaffRole } from '@goalxi/database';
import { NotificationType } from '../notification/notification-redis.service';
import { calculateTerminationFee, StaffsService } from './staffs.service';

describe('StaffsService hiring limits', () => {
  const staffRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn((value: Partial<StaffEntity>) => ({ id: 1, ...value })),
    save: jest.fn(async (value: Partial<StaffEntity>) => value),
  };
  const teamRepo = { findOne: jest.fn() };
  const financeRepo = { findOne: jest.fn() };
  const assignmentRepo = { find: jest.fn(), remove: jest.fn() };
  const financeService = { processTransaction: jest.fn() };
  const notificationService = { create: jest.fn() };

  let service: StaffsService;

  beforeEach(() => {
    jest.clearAllMocks();
    assignmentRepo.find.mockResolvedValue([]);
    notificationService.create.mockResolvedValue(undefined);
    service = new StaffsService(
      staffRepo as never,
      teamRepo as never,
      financeRepo as never,
      assignmentRepo as never,
      {} as never,
      { manager: {} } as never,
      financeService as never,
      notificationService as never,
    );
    (service as unknown as { gameStart: Date }).gameStart = new Date(
      '2026-01-05T00:00:00Z',
    );
  });

  it('rejects a sixth active staff member', async () => {
    staffRepo.find.mockResolvedValue(
      Array.from({ length: 5 }, () => ({
        role: StaffRole.TECHNICAL_COACH,
        isActive: true,
      })),
    );

    await expect(
      service.hire(
        1,
        StaffRole.TACTICAL_ASSISTANT,
        StaffLevel.LEVEL_1,
        'user-1',
      ),
    ).rejects.toThrow('最多只能聘用5名职员');
    expect(teamRepo.findOne).not.toHaveBeenCalled();
  });

  it('hires an inert role when a slot is free', async () => {
    staffRepo.find.mockResolvedValue([
      { role: StaffRole.FITNESS_COACH, isActive: true },
    ]);
    teamRepo.findOne.mockResolvedValue({ id: 1 });
    financeRepo.findOne.mockResolvedValue({ balance: 1_000_000 });

    const staff = await service.hire(
      1,
      StaffRole.FINANCE_DIRECTOR,
      StaffLevel.LEVEL_2,
      'user-1',
    );

    expect(staff.role).toBe(StaffRole.FINANCE_DIRECTOR);
    expect(staff.salary).toBe(10000);
    expect(staff.name).toMatch(/^Director /);
    expect(staff.nationality).toBeTruthy();
    expect(staff.appearance).toMatchObject({
      portraitKey: expect.stringMatching(/^finance_director-/),
      gender: expect.stringMatching(/^(male|female)$/),
      nationality: expect.any(String),
    });
    expect(staffRepo.save).toHaveBeenCalledTimes(1);
    expect(financeService.processTransaction).not.toHaveBeenCalled();
    expect(notificationService.create).toHaveBeenCalledWith({
      userId: 'user-1',
      type: NotificationType.STAFF_HIRED,
      messageKey: 'notification.staffHired',
      data: expect.objectContaining({
        staffId: 1,
        staffName: staff.name,
        staffRole: StaffRole.FINANCE_DIRECTOR,
        level: StaffLevel.LEVEL_2,
        salary: 10_000,
        isAcademy: false,
      }),
    });
    expect(
      notificationService.create.mock.calls[0][0].data,
    ).not.toHaveProperty('signingFee');
  });

  it('emits STAFF_FIRED with fee when dismissing a senior staff member early', async () => {
    const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    staffRepo.findOne.mockResolvedValue({
      id: 2,
      teamId: 1,
      name: 'Coach Lee',
      role: StaffRole.FITNESS_COACH,
      level: StaffLevel.LEVEL_1,
      salary: 500,
      contractExpiry: futureExpiry,
      isActive: true,
    });
    financeRepo.findOne.mockResolvedValue({ balance: 100_000 });

    await service.fire(2, 'user-1');

    expect(notificationService.create).toHaveBeenCalledWith({
      userId: 'user-1',
      type: NotificationType.STAFF_FIRED,
      messageKey: 'notification.staffFired',
      data: expect.objectContaining({
        staffId: 2,
        staffName: 'Coach Lee',
        staffRole: StaffRole.FITNESS_COACH,
        level: StaffLevel.LEVEL_1,
        terminationFee: 1000,
        isAcademy: false,
      }),
    });
  });

  it('emits STAFF_FIRED without fee for academy staff dismissal', async () => {
    staffRepo.findOne.mockResolvedValue({
      id: 3,
      teamId: 1,
      name: 'Scout Lin',
      role: StaffRole.YOUTH_SCOUT,
      level: StaffLevel.LEVEL_2,
      salary: 2000,
      contractExpiry: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      isActive: true,
    });

    await service.fire(3, 'user-1');

    expect(notificationService.create).toHaveBeenCalledWith({
      userId: 'user-1',
      type: NotificationType.STAFF_FIRED,
      messageKey: 'notification.staffFiredNoFee',
      data: expect.objectContaining({
        staffId: 3,
        staffName: 'Scout Lin',
        staffRole: StaffRole.YOUTH_SCOUT,
        level: StaffLevel.LEVEL_2,
        terminationFee: 0,
        isAcademy: true,
      }),
    });
  });

  it('does not fail hire or fire when notification emission fails', async () => {
    staffRepo.find.mockResolvedValue([]);
    teamRepo.findOne.mockResolvedValue({ id: 1, userId: 'user-1' });
    financeRepo.findOne.mockResolvedValue({ balance: 1_000_000 });
    notificationService.create.mockRejectedValue(new Error('redis down'));

    await expect(
      service.hire(
        1,
        StaffRole.FINANCE_DIRECTOR,
        StaffLevel.LEVEL_1,
        'user-1',
      ),
    ).resolves.toMatchObject({ role: StaffRole.FINANCE_DIRECTOR });

    staffRepo.findOne.mockResolvedValue({
      id: 4,
      teamId: 1,
      name: 'Expired Coach',
      role: StaffRole.FITNESS_COACH,
      level: StaffLevel.LEVEL_1,
      salary: 500,
      contractExpiry: new Date('2025-01-01T00:00:00Z'),
      isActive: true,
    });
    await expect(service.fire(4, 'user-1')).resolves.toBeUndefined();
  });

  it('prices a dismissal by remaining weeks, and 0 after expiry', () => {
    const now = new Date('2026-11-13T00:00:00Z');
    expect(
      calculateTerminationFee(
        {
          salary: 2000,
          contractExpiry: new Date('2027-01-29T00:00:00Z'),
        },
        now,
      ),
    ).toBe(44_000);
    expect(
      calculateTerminationFee(
        {
          salary: 2000,
          contractExpiry: new Date('2026-11-12T00:00:00Z'),
        },
        now,
      ),
    ).toBe(0);
  });

  it('rejects a trained skill on a role with no training category', async () => {
    await expect(
      service.hire(
        1,
        StaffRole.PSYCHOLOGY_EXPERT,
        StaffLevel.LEVEL_1,
        'user-1',
        'passing',
      ),
    ).rejects.toThrow('Invalid trained skill');
    expect(staffRepo.find).not.toHaveBeenCalled();
  });

  it('requires a valid trained skill when hiring a specialized senior coach', async () => {
    await expect(
      service.hire(
        1,
        StaffRole.PSYCHOLOGY_COACH,
        StaffLevel.LEVEL_2,
        'user-1',
      ),
    ).rejects.toThrow('must specify a valid trained skill');
    expect(staffRepo.find).not.toHaveBeenCalled();
  });

  it('rejects clearing a specialized coach trained skill to null/random', async () => {
    staffRepo.findOne.mockResolvedValue({
      id: 5,
      teamId: 1,
      role: StaffRole.PSYCHOLOGY_COACH,
      trainedSkill: 'composure',
      isActive: true,
    });
    await expect(
      service.updateTrainedSkill(5, null),
    ).rejects.toThrow('Invalid trained skill');
  });
});

describe('StaffsService goalkeeper assignment', () => {
  const staffRepo = { findOne: jest.fn() };
  const assignmentRepo = {
    count: jest.fn(),
    delete: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };
  const playerRepo = { findOne: jest.fn() };
  let service: StaffsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new StaffsService(
      staffRepo as never,
      {} as never,
      {} as never,
      assignmentRepo as never,
      playerRepo as never,
      { manager: {} } as never,
      {} as never,
      { create: jest.fn() } as never,
    );
  });

  it('rejects a goalkeeper assigned to a technical coach', async () => {
    staffRepo.findOne.mockResolvedValue({
      id: 6,
      teamId: 1,
      role: StaffRole.TECHNICAL_COACH,
      isActive: true,
    });
    playerRepo.findOne.mockResolvedValue({
      id: 1,
      teamId: 1,
      isGoalkeeper: true,
    });

    await expect(service.assignPlayer(6, 1)).rejects.toThrow(
      'Goalkeepers cannot train with the technical coach',
    );
  });

  it('allows a goalkeeper assigned to a strength coach', async () => {
    staffRepo.findOne.mockResolvedValue({
      id: 6,
      teamId: 1,
      role: StaffRole.STRENGTH_COACH,
      isActive: true,
    });
    playerRepo.findOne.mockResolvedValue({
      id: 1,
      teamId: 1,
      isGoalkeeper: true,
    });
    assignmentRepo.count.mockResolvedValue(0);
    assignmentRepo.delete.mockResolvedValue({});
    assignmentRepo.create.mockImplementation((value) => value);
    assignmentRepo.save.mockImplementation(async (value) => value);

    await expect(service.assignPlayer(6, 1)).resolves.toMatchObject({
      coachId: 6,
      playerId: 1,
      trainingCategory: 'physical',
    });
  });

  it('rejects an outfield player assigned to a goalkeeper coach', async () => {
    staffRepo.findOne.mockResolvedValue({
      id: 6,
      teamId: 1,
      role: StaffRole.GOALKEEPER_COACH,
      isActive: true,
    });
    playerRepo.findOne.mockResolvedValue({
      id: 1,
      teamId: 1,
      isGoalkeeper: false,
    });

    await expect(service.assignPlayer(6, 1)).rejects.toThrow(
      'Goalkeeper coaches can only train goalkeepers',
    );
  });

  it('caps goalkeeper coach assignments at 2 goalkeepers', async () => {
    staffRepo.findOne.mockResolvedValue({
      id: 6,
      teamId: 1,
      role: StaffRole.GOALKEEPER_COACH,
      isActive: true,
    });
    playerRepo.findOne.mockResolvedValue({
      id: 3,
      teamId: 1,
      isGoalkeeper: true,
    });
    assignmentRepo.count.mockResolvedValue(2);

    await expect(service.assignPlayer(6, 3)).rejects.toThrow(
      'Coach can only manage 2 players',
    );
  });
});

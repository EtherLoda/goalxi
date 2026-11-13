import { StaffEntity, StaffLevel, StaffRole } from '@goalxi/database';
import { calculateTerminationFee, StaffsService } from './staffs.service';

describe('StaffsService hiring limits', () => {
  const staffRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn((value: Partial<StaffEntity>) => value),
    save: jest.fn(async (value: Partial<StaffEntity>) => value),
  };
  const teamRepo = { findOne: jest.fn() };
  const financeRepo = { findOne: jest.fn() };
  const financeService = { processTransaction: jest.fn() };

  let service: StaffsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new StaffsService(
      staffRepo as never,
      teamRepo as never,
      financeRepo as never,
      {} as never,
      {} as never,
      { manager: {} } as never,
      financeService as never,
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
        'team-1',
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
    teamRepo.findOne.mockResolvedValue({ id: 'team-1' });
    financeRepo.findOne.mockResolvedValue({ balance: 1_000_000 });

    const staff = await service.hire(
      'team-1',
      StaffRole.FINANCE_DIRECTOR,
      StaffLevel.LEVEL_2,
      'user-1',
    );

    expect(staff.role).toBe(StaffRole.FINANCE_DIRECTOR);
    expect(staff.salary).toBe(2000);
    expect(staff.name).toMatch(/^Director /);
    expect(staff.nationality).toBeTruthy();
    expect(staff.appearance).toMatchObject({
      portraitKey: expect.stringMatching(/^finance_director-/),
      gender: expect.stringMatching(/^(male|female)$/),
      nationality: expect.any(String),
    });
    expect(staffRepo.save).toHaveBeenCalledTimes(1);
    expect(financeService.processTransaction).toHaveBeenCalledTimes(1);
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
        'team-1',
        StaffRole.PSYCHOLOGY_EXPERT,
        StaffLevel.LEVEL_1,
        'user-1',
        'passing',
      ),
    ).rejects.toThrow('Invalid trained skill');
    expect(staffRepo.find).not.toHaveBeenCalled();
  });
});

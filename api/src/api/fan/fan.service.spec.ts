import { calculateMatchAttendance, FanEntity } from '@goalxi/database';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FanService } from './fan.service';

describe('FanService', () => {
  let service: FanService;
  let fanRepository: Repository<FanEntity>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FanService,
        {
          provide: getRepositoryToken(FanEntity),
          useValue: {
            findOne: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<FanService>(FanService);
    fanRepository = module.get<Repository<FanEntity>>(
      getRepositoryToken(FanEntity),
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('calculateAttendance', () => {
    const capacity = 10000;

    it('should return 0 for zero fans with random fluctuation', () => {
      const attendance = calculateMatchAttendance(0, 0, 50, 50, capacity, 4);
      expect(attendance).toBe(0);
    });

    it('should calculate attendance for small fan base', () => {
      // 1000 home fans, L4 cap = 120_000, ratio = 1/120 ≈ 0.00833
      // homeConv = 0.2 + 0.35 / (1 + 2.5 * 0.00833) ≈ 0.5429
      // homeRate = 0.8 => base home = floor(1000 * 0.5429 * 0.8) = 434
      const attendance = calculateMatchAttendance(1000, 0, 50, 50, capacity, 4);
      // With fluctuation 0.95 ~ 1.05: 412 ~ 456
      expect(attendance).toBeGreaterThanOrEqual(412);
      expect(attendance).toBeLessThanOrEqual(456);
    });

    it('should cap attendance at stadium capacity', () => {
      const attendance = calculateMatchAttendance(
        100_000,
        100_000,
        100,
        100,
        capacity,
        4,
      );
      expect(attendance).toBe(capacity);
    });

    it('should consider home morale in home fan attendance', () => {
      const lowMorale = calculateMatchAttendance(10_000, 0, 20, 50, capacity, 4);
      const highMorale = calculateMatchAttendance(10_000, 0, 100, 50, capacity, 4);
      expect(highMorale).toBeGreaterThan(lowMorale);
    });

    it('should consider away morale in away fan attendance', () => {
      const lowMorale = calculateMatchAttendance(0, 10_000, 50, 20, capacity, 4);
      const highMorale = calculateMatchAttendance(0, 10_000, 50, 100, capacity, 4);
      expect(highMorale).toBeGreaterThan(lowMorale);
    });

    it('should handle only home fans', () => {
      // 10000 home fans, L4 cap = 120_000, ratio = 1/12 ≈ 0.08333
      // homeConv = 0.2 + 0.35 / (1 + 2.5/12) ≈ 0.48966
      // home = floor(10000 * 0.48966 * 0.8) = 3917
      const attendance = calculateMatchAttendance(10_000, 0, 50, 50, capacity, 4);
      // With fluctuation 0.95 ~ 1.05: 3721 ~ 4113
      expect(attendance).toBeGreaterThanOrEqual(3721);
      expect(attendance).toBeLessThanOrEqual(4113);
    });

    it('should handle only away fans', () => {
      // away = 10000 * 0.08 * 0.8 = 640
      const attendance = calculateMatchAttendance(0, 10_000, 50, 50, capacity, 4);
      expect(attendance).toBeGreaterThanOrEqual(608);
      expect(attendance).toBeLessThanOrEqual(672);
    });

    it('should combine all attendance sources', () => {
      // home = 3917, away = 5000 * 0.08 * 0.8 = 320 => total = 4237
      const attendance = calculateMatchAttendance(
        10_000,
        5_000,
        50,
        50,
        capacity,
        4,
      );
      // With fluctuation 0.95 ~ 1.05: 4025 ~ 4449
      expect(attendance).toBeGreaterThanOrEqual(4025);
      expect(attendance).toBeLessThanOrEqual(4449);
    });

    it('home conversion rate is ~55% when ratio≈0 (micro club)', () => {
      // 500 fans, fallback cap 100_000 (tier=5), ratio = 0.005
      // homeConv ≈ 0.5457, home = floor(500 * 0.5457 * 0.8) = 218
      const attendance = calculateMatchAttendance(500, 0, 50, 50, capacity, 5);
      expect(attendance).toBeGreaterThanOrEqual(207);
      expect(attendance).toBeLessThanOrEqual(229);
    });

    it('home conversion rate tapers smoothly at ratio=0.5 (mid-tier club)', () => {
      // 50k fans, cap 100k (tier=5), ratio = 0.5, homeConv = 0.2 + 0.35 / 2.25 = 0.35556
      // home = floor(50000 * 0.35556 * 0.8) = 14222
      const attendance = calculateMatchAttendance(50_000, 0, 50, 50, capacity, 5);
      expect(attendance).toBe(capacity);
      const uncapped = calculateMatchAttendance(50_000, 0, 50, 50, 25_000, 5);
      expect(uncapped).toBeGreaterThanOrEqual(13_510);
      expect(uncapped).toBeLessThanOrEqual(14_934);
    });

    it('home conversion rate stays strictly increasing up to ratio=1 (saturated)', () => {
      // 100k fans, cap 100k (tier=5), ratio = 1, homeConv = 0.2 + 0.35 / 3.5 = 0.30
      // home = floor(100000 * 0.30 * 0.8) = 24000
      const attendance = calculateMatchAttendance(100_000, 0, 50, 50, capacity, 5);
      expect(attendance).toBe(capacity);
      const uncapped = calculateMatchAttendance(100_000, 0, 50, 50, 40_000, 5);
      expect(uncapped).toBeGreaterThanOrEqual(22_800);
      expect(uncapped).toBeLessThanOrEqual(25_200);
    });

    it('away conversion stays 0.08 regardless of tier cap (no small-club bonus)', () => {
      const underL4 = calculateMatchAttendance(0, 10_000, 50, 50, capacity, 4);
      const underL1 = calculateMatchAttendance(0, 10_000, 50, 50, capacity, 1);
      const underL5 = calculateMatchAttendance(0, 10_000, 50, 50, capacity, 5);
      for (const att of [underL4, underL1, underL5]) {
        expect(att).toBeGreaterThanOrEqual(608);
        expect(att).toBeLessThanOrEqual(672);
      }
    });
  });

  describe('getByTeamId', () => {
    it('enriches fan row with 7-tier seasonExpectationTier metadata without internal targetPosition', async () => {
      const fan = {
        teamId: 'team-1',
        totalFans: 25_000,
        fanEmotion: 60,
        seasonExpectation: 7,
        seasonsInTier: 1,
      } as unknown as FanEntity;
      (fanRepository.findOne as jest.Mock).mockResolvedValueOnce(fan);

      const res = await service.getByTeamId('team-1');
      expect(res).not.toBeNull();
      expect(res!.seasonExpectationTier).toEqual({
        level: 7,
        code: 'title_or_bust',
        zh: '志在夺冠',
        en: 'Title or Bust',
      });
      expect((res!.seasonExpectationTier as any).targetPosition).toBeUndefined();
    });
  });

  describe('updateAfterMatchByPower', () => {
    it('gives a larger emotion lift for an underdog upset than a heavy favorite win', async () => {
      const underdogFan = {
        teamId: 'team-underdog',
        fanEmotion: 50,
        recentForm: '',
      } as unknown as FanEntity;
      const favoriteFan = {
        teamId: 'team-favorite',
        fanEmotion: 50,
        recentForm: '',
      } as unknown as FanEntity;

      (fanRepository.findOne as jest.Mock)
        .mockResolvedValueOnce(underdogFan)
        .mockResolvedValueOnce(favoriteFan);
      (fanRepository.save as jest.Mock).mockImplementation(async (f) => f);

      const resUnderdog = await service.updateAfterMatchByPower(
        'team-underdog',
        1,
        0.15,
        1,
        'W',
      );
      const resFavorite = await service.updateAfterMatchByPower(
        'team-favorite',
        1,
        0.85,
        1,
        'W',
      );

      expect(resUnderdog!.fanEmotion).toBeGreaterThan(resFavorite!.fanEmotion);
      expect(resUnderdog!.recentForm).toBe('W');
    });

    it('clamps fanEmotion within [0, 100]', async () => {
      const fan = {
        teamId: 'team-low',
        fanEmotion: 2,
        recentForm: 'LLLL',
      } as unknown as FanEntity;
      (fanRepository.findOne as jest.Mock).mockResolvedValueOnce(fan);
      (fanRepository.save as jest.Mock).mockImplementation(async (f) => f);

      const res = await service.updateAfterMatchByPower(
        'team-low',
        0,
        0.9,
        -4,
        'L',
      );
      expect(res!.fanEmotion).toBe(0);
      expect(res!.recentForm).toBe('LLLLL');
    });
  });
});

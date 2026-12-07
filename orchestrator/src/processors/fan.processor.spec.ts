import {
  FanEntity,
  LeagueStandingEntity,
  StaffEntity,
  StaffRole,
  TeamEntity,
} from '@goalxi/database';
import { LOGGER_SERVICE } from '@goalxi/logger';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Job } from 'bullmq';
import {
  NotificationService,
  NotificationType,
} from '../notification/notification.service';
import { FanProcessor } from './fan.processor';

describe('FanProcessor', () => {
  let processor: FanProcessor;
  let fanRepo: { findOne: jest.Mock; save: jest.Mock };
  let teamRepo: { find: jest.Mock };
  let standingRepo: { find: jest.Mock };
  let staffRepo: { find: jest.Mock };
  let notificationService: { create: jest.Mock };

  beforeEach(async () => {
    fanRepo = {
      findOne: jest.fn(),
      save: jest.fn(async (f) => f),
    };
    teamRepo = { find: jest.fn().mockResolvedValue([]) };
    standingRepo = { find: jest.fn().mockResolvedValue([]) };
    staffRepo = { find: jest.fn().mockResolvedValue([]) };
    notificationService = {
      create: jest.fn().mockResolvedValue({ id: 'n-1' }),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        FanProcessor,
        {
          provide: LOGGER_SERVICE,
          useValue: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
        },
        { provide: getRepositoryToken(FanEntity), useValue: fanRepo },
        { provide: getRepositoryToken(TeamEntity), useValue: teamRepo },
        {
          provide: getRepositoryToken(LeagueStandingEntity),
          useValue: standingRepo,
        },
        { provide: getRepositoryToken(StaffEntity), useValue: staffRepo },
        { provide: NotificationService, useValue: notificationService },
      ],
    }).compile();

    processor = moduleRef.get(FanProcessor);
  });

  it('persists integer lastWeeklyChange and emits fanCountIncreased / fanCountDecreased news for human clubs (skips BOTs)', async () => {
    teamRepo.find.mockResolvedValue([
      {
        id: 1,
        userId: 'user-grow',
        isBot: false,
        league: { tier: 4 },
      },
      {
        id: 2,
        userId: 'user-shrink',
        isBot: false,
        league: { tier: 1 },
      },
      {
        id: 3,
        userId: null,
        isBot: true,
        league: { tier: 4 },
      },
    ]);

    const growFan = {
      teamId: 1,
      totalFans: 10_000,
      lastWeeklyChange: 0,
      fanEmotion: 80,
    };
    const shrinkFan = {
      teamId: 2,
      totalFans: 295_000,
      lastWeeklyChange: 0,
      fanEmotion: 5,
    };
    const botFan = {
      teamId: 3,
      totalFans: 10_000,
      lastWeeklyChange: 0,
      fanEmotion: 50,
    };

    fanRepo.findOne
      .mockResolvedValueOnce(growFan)
      .mockResolvedValueOnce(shrinkFan)
      .mockResolvedValueOnce(botFan);

    const res = await processor.process({
      data: { season: 1, week: 4 },
    } as Job);

    expect(res.fansUpdated).toBe(3);
    expect(Number.isInteger(growFan.totalFans)).toBe(true);
    expect(growFan.lastWeeklyChange).toBeGreaterThan(0);
    expect(growFan.totalFans).toBe(10_000 + growFan.lastWeeklyChange);

    expect(Number.isInteger(shrinkFan.totalFans)).toBe(true);
    expect(shrinkFan.lastWeeklyChange).toBeLessThan(0);
    expect(shrinkFan.totalFans).toBe(295_000 + shrinkFan.lastWeeklyChange);

    // Notifications emitted only for the 2 human clubs, not the BOT
    expect(notificationService.create).toHaveBeenCalledTimes(2);
    expect(notificationService.create).toHaveBeenNthCalledWith(
      1,
      'user-grow',
      NotificationType.FAN_COUNT_CHANGED,
      'notification.fanCountIncreased',
      expect.objectContaining({
        delta: growFan.lastWeeklyChange,
        signedDelta: growFan.lastWeeklyChange,
        totalFans: growFan.totalFans,
        season: 1,
        week: 4,
      }),
    );
    expect(notificationService.create).toHaveBeenNthCalledWith(
      2,
      'user-shrink',
      NotificationType.FAN_COUNT_CHANGED,
      'notification.fanCountDecreased',
      expect.objectContaining({
        delta: Math.abs(shrinkFan.lastWeeklyChange),
        signedDelta: shrinkFan.lastWeeklyChange,
        totalFans: shrinkFan.totalFans,
        season: 1,
        week: 4,
      }),
    );
  });

  it('continues updating remaining clubs when a notification write fails', async () => {
    teamRepo.find.mockResolvedValue([
      { id: 1, userId: 'u-1', isBot: false, league: { tier: 4 } },
      { id: 2, userId: 'u-2', isBot: false, league: { tier: 4 } },
    ]);
    fanRepo.findOne
      .mockResolvedValueOnce({ teamId: 1, totalFans: 10_000, fanEmotion: 60 })
      .mockResolvedValueOnce({ teamId: 2, totalFans: 10_000, fanEmotion: 60 });
    notificationService.create
      .mockRejectedValueOnce(new Error('redis blip'))
      .mockResolvedValueOnce({ id: 'n-2' });

    const res = await processor.process({ data: { season: 1, week: 5 } } as Job);
    expect(res.fansUpdated).toBe(2);
    expect(notificationService.create).toHaveBeenCalledTimes(2);
  });

  it('evaluates current league standing against 7-tier seasonExpectation', async () => {
    teamRepo.find.mockResolvedValue([
      { id: 1, userId: 'u-1', isBot: false, league: { tier: 2 } },
      { id: 2, userId: 'u-2', isBot: false, league: { tier: 2 } },
    ]);
    standingRepo.find.mockResolvedValue([
      { teamId: 1, position: 9, played: 6 },
      { teamId: 2, position: 9, played: 6 },
    ]);

    const relegatedFan = {
      teamId: 1,
      totalFans: 130_000,
      lastWeeklyChange: 0,
      fanEmotion: 50,
      seasonExpectation: 7,
      seasonsInTier: 1,
    };
    const promotedFan = {
      teamId: 2,
      totalFans: 130_000,
      lastWeeklyChange: 0,
      fanEmotion: 50,
      seasonExpectation: 2,
      seasonsInTier: 1,
    };
    fanRepo.findOne
      .mockResolvedValueOnce(relegatedFan)
      .mockResolvedValueOnce(promotedFan);

    await processor.process({ data: { season: 2, week: 3, slot: 'mid' } } as Job);

    expect(relegatedFan.lastWeeklyChange).toBeLessThan(0);
    expect(promotedFan.lastWeeklyChange).toBeGreaterThan(0);
  });

  it('passes matchesPlayed to damp early-season standings noise and reverts fanEmotion at semi-weekly pace', async () => {
    teamRepo.find.mockResolvedValue([
      { id: 1, userId: 'u-early', isBot: false, league: { tier: 1 } },
      { id: 2, userId: 'u-full', isBot: false, league: { tier: 1 } },
    ]);
    standingRepo.find.mockResolvedValue([
      { teamId: 1, position: 15, played: 1 },
      { teamId: 2, position: 15, played: 6 },
    ]);

    const earlyFan = {
      teamId: 1,
      totalFans: 160_000,
      lastWeeklyChange: 0,
      fanEmotion: 90,
      seasonExpectation: 6,
      seasonsInTier: 3,
    };
    const fullFan = {
      teamId: 2,
      totalFans: 160_000,
      lastWeeklyChange: 0,
      fanEmotion: 90,
      seasonExpectation: 6,
      seasonsInTier: 3,
    };
    fanRepo.findOne
      .mockResolvedValueOnce(earlyFan)
      .mockResolvedValueOnce(fullFan);

    await processor.process({ data: { season: 3, week: 1, slot: 'mid' } } as Job);

    // At played=1 with high emotion (90), standings noise is heavily damped vs played=6
    expect(earlyFan.lastWeeklyChange).toBeGreaterThan(fullFan.lastWeeklyChange);
    // Semi-weekly emotion reversion from 90 moves to 88 (~5.1%), not 86 (10%)
    expect(earlyFan.fanEmotion).toBe(88);
    expect(fullFan.fanEmotion).toBe(88);
  });

  it('adds +20 fans per tick per active Marketing Director level below cap', async () => {
    teamRepo.find.mockResolvedValue([
      { id: 1, userId: 'u-base', isBot: false, league: { tier: 4 } },
      { id: 2, userId: 'u-mkt', isBot: false, league: { tier: 4 } },
    ]);
    standingRepo.find.mockResolvedValue([
      { teamId: 1, position: 8, played: 10 },
      { teamId: 2, position: 8, played: 10 },
    ]);
    staffRepo.find.mockResolvedValue([
      { teamId: 2, role: StaffRole.FINANCE_DIRECTOR, level: 4, isActive: true },
    ]);

    const baseFan = {
      teamId: 1,
      totalFans: 75_000,
      lastWeeklyChange: 0,
      fanEmotion: 50,
      seasonExpectation: 4,
      seasonsInTier: 4,
    };
    const mktFan = {
      teamId: 2,
      totalFans: 75_000,
      lastWeeklyChange: 0,
      fanEmotion: 50,
      seasonExpectation: 4,
      seasonsInTier: 4,
    };
    fanRepo.findOne
      .mockResolvedValueOnce(baseFan)
      .mockResolvedValueOnce(mktFan);

    await processor.process({ data: { season: 4, week: 4, slot: 'mid' } } as Job);

    expect(baseFan.lastWeeklyChange).toBe(0);
    expect(mktFan.lastWeeklyChange).toBe(80); // Lv4 * 20 fans/tick
    expect(mktFan.totalFans).toBe(75_080);
  });
});

import { FanEntity, LeagueStandingEntity, TeamEntity } from '@goalxi/database';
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
  let notificationService: { create: jest.Mock };

  beforeEach(async () => {
    fanRepo = {
      findOne: jest.fn(),
      save: jest.fn(async (f) => f),
    };
    teamRepo = { find: jest.fn().mockResolvedValue([]) };
    standingRepo = { find: jest.fn().mockResolvedValue([]) };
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

    await processor.process({ data: { season: 2, week: 3 } } as Job);

    expect(relegatedFan.lastWeeklyChange).toBeLessThan(0);
    expect(promotedFan.lastWeeklyChange).toBeGreaterThan(0);
  });
});

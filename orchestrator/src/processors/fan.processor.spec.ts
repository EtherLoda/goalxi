import { FanEntity, TeamEntity } from '@goalxi/database';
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
  let notificationService: { create: jest.Mock };

  beforeEach(async () => {
    fanRepo = {
      findOne: jest.fn(),
      save: jest.fn(async (f) => f),
    };
    teamRepo = { find: jest.fn().mockResolvedValue([]) };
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
        { provide: NotificationService, useValue: notificationService },
      ],
    }).compile();

    processor = moduleRef.get(FanProcessor);
  });

  it('persists integer lastWeeklyChange and emits fanCountIncreased / fanCountDecreased news for human clubs (skips BOTs)', async () => {
    teamRepo.find.mockResolvedValue([
      {
        id: 'team-grow',
        userId: 'user-grow',
        isBot: false,
        league: { tier: 4 },
      },
      {
        id: 'team-shrink',
        userId: 'user-shrink',
        isBot: false,
        league: { tier: 1 },
      },
      {
        id: 'team-bot',
        userId: null,
        isBot: true,
        league: { tier: 4 },
      },
    ]);

    const growFan = {
      teamId: 'team-grow',
      totalFans: 10_000,
      lastWeeklyChange: 0,
      fanEmotion: 80,
    };
    const shrinkFan = {
      teamId: 'team-shrink',
      totalFans: 295_000,
      lastWeeklyChange: 0,
      fanEmotion: 5,
    };
    const botFan = {
      teamId: 'team-bot',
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
      { id: 't-1', userId: 'u-1', isBot: false, league: { tier: 4 } },
      { id: 't-2', userId: 'u-2', isBot: false, league: { tier: 4 } },
    ]);
    fanRepo.findOne
      .mockResolvedValueOnce({ teamId: 't-1', totalFans: 10_000, fanEmotion: 60 })
      .mockResolvedValueOnce({ teamId: 't-2', totalFans: 10_000, fanEmotion: 60 });
    notificationService.create
      .mockRejectedValueOnce(new Error('redis blip'))
      .mockResolvedValueOnce({ id: 'n-2' });

    const res = await processor.process({ data: { season: 1, week: 5 } } as Job);
    expect(res.fansUpdated).toBe(2);
    expect(notificationService.create).toHaveBeenCalledTimes(2);
  });
});

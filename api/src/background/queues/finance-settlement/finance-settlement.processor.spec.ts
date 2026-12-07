import { BankruptcyService } from '@/api/bankruptcy/bankruptcy.service';
import { FinanceService } from '@/api/finance/finance.service';
import {
  NotificationRedisService,
  NotificationType,
} from '@/api/notification/notification-redis.service';
import { LOGGER_SERVICE } from '@goalxi/logger';
import { Test } from '@nestjs/testing';
import { Job } from 'bullmq';
import { FinanceSettlementProcessor } from './finance-settlement.processor';

describe('FinanceSettlementProcessor', () => {
  let processor: FinanceSettlementProcessor;
  let financeService: { processWeeklySettlement: jest.Mock };
  let bankruptcyService: { evaluate: jest.Mock };
  let notificationService: { create: jest.Mock };
  let logger: {
    info: jest.Mock;
    warn: jest.Mock;
    error: jest.Mock;
    child: jest.Mock;
  };

  beforeEach(async () => {
    financeService = { processWeeklySettlement: jest.fn() };
    bankruptcyService = { evaluate: jest.fn().mockResolvedValue(undefined) };
    notificationService = {
      create: jest.fn().mockResolvedValue({ id: 'notif-1' }),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      child: jest.fn(),
    };
    logger.child.mockReturnValue(logger);

    const moduleRef = await Test.createTestingModule({
      providers: [
        FinanceSettlementProcessor,
        { provide: LOGGER_SERVICE, useValue: logger },
        { provide: FinanceService, useValue: financeService },
        { provide: BankruptcyService, useValue: bankruptcyService },
        { provide: NotificationRedisService, useValue: notificationService },
      ],
    }).compile();

    processor = moduleRef.get(FinanceSettlementProcessor);
  });

  it('emits SPONSORSHIP_RECEIVED news for human clubs on fresh weekly settlement', async () => {
    financeService.processWeeklySettlement.mockResolvedValue({
      balance: 600_000,
      sponsorship: 128_600,
      expensesDue: 50_000,
      expensesPaid: 50_000,
      capped: false,
      alreadySettled: false,
      userId: 'user-1',
      isBot: false,
      tier: 4,
      fanCount: 10_000,
    });

    await processor.process({
      data: { teamId: 10, season: 2, week: 3 },
    } as Job);

    expect(bankruptcyService.evaluate).toHaveBeenCalledTimes(1);
    expect(notificationService.create).toHaveBeenCalledWith({
      userId: 'user-1',
      type: NotificationType.SPONSORSHIP_RECEIVED,
      messageKey: 'notification.sponsorshipReceived',
      data: {
        amount: 128_600,
        season: 2,
        week: 3,
        tier: 4,
        totalFans: 10_000,
      },
      dedupeKey: 'sponsorship-received:10:2:3',
    });
  });

  it('skips sponsorship news when already settled or for BOT clubs', async () => {
    financeService.processWeeklySettlement.mockResolvedValueOnce({
      balance: 600_000,
      sponsorship: 0,
      expensesDue: 0,
      expensesPaid: 0,
      capped: false,
      alreadySettled: true,
      userId: 'user-1',
      isBot: false,
      tier: 4,
    });

    await processor.process({
      data: { teamId: 10, season: 2, week: 3 },
    } as Job);

    financeService.processWeeklySettlement.mockResolvedValueOnce({
      balance: 128_600,
      sponsorship: 128_600,
      expensesDue: 0,
      expensesPaid: 0,
      capped: false,
      alreadySettled: false,
      userId: null,
      isBot: true,
      tier: 4,
      fanCount: 10_000,
    });

    await processor.process({
      data: { teamId: 11, season: 2, week: 3 },
    } as Job);

    expect(notificationService.create).not.toHaveBeenCalled();
  });

  it('does not fail weekly settlement when Redis notification write throws', async () => {
    financeService.processWeeklySettlement.mockResolvedValue({
      balance: 600_000,
      sponsorship: 128_600,
      expensesDue: 50_000,
      expensesPaid: 50_000,
      capped: false,
      alreadySettled: false,
      userId: 'user-1',
      isBot: false,
      tier: 4,
      fanCount: 10_000,
    });
    notificationService.create.mockRejectedValueOnce(new Error('redis down'));

    await expect(
      processor.process({
        data: { teamId: 10, season: 2, week: 3 },
      } as Job),
    ).resolves.toBeUndefined();

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('sponsorship payout'),
    );
  });
});

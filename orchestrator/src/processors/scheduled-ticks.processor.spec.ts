import { LOGGER_SERVICE } from '@goalxi/logger';
import { Test } from '@nestjs/testing';
import { Job } from 'bullmq';
import { AcademySeasonService } from '../services/academy-season.service';
import { FinanceSchedulerService } from '../scheduler/finance-scheduler.service';
import { InjuryRecoveryService } from '../scheduler/injury-recovery.service';
import { LeagueAwardService } from '../scheduler/league-award.service';
import { MoraleDailyService } from '../scheduler/morale-daily.service';
import { PlayerWageSchedulerService } from '../scheduler/player-wage-scheduler.service';
import { SCHEDULED_TICKS, ScheduledTickId } from '../scheduler/scheduled-ticks.constants';
import { SeasonTransitionService } from '../scheduler/season-transition.service';
import { SeniorDeclineSchedulerService } from '../scheduler/senior-decline-scheduler.service';
import { StaffContractSchedulerService } from '../scheduler/staff-contract.scheduler';
import { TrainingRosterLockSchedulerService } from '../scheduler/training-roster-lock.scheduler';
import { WeatherSchedulerService } from '../scheduler/weather-scheduler.service';
import { WeeklySettlementService } from '../scheduler/weekly-settlement.service';
import { ScheduledTicksProcessor } from './scheduled-ticks.processor';

describe('ScheduledTicksProcessor', () => {
  let processor: ScheduledTicksProcessor;
  let mocks: {
    trainingRosterLock: { lockRosters: jest.Mock };
    weeklySettlement: {
      processWeeklySettlement: jest.Mock;
      processFanSettlement: jest.Mock;
    };
    moraleDaily: {
      processWeeklyPowerRating: jest.Mock;
      processDailyMorale: jest.Mock;
    };
    financeScheduler: { processWeeklyFinanceSettlement: jest.Mock };
    seniorDecline: { triggerWeeklyDecline: jest.Mock };
    seasonTransition: {
      checkAndGeneratePlayoffs: jest.Mock;
      processPlayoffResultsAndSwap: jest.Mock;
      checkAndProcessSeasonStart: jest.Mock;
    };
    leagueAward: { checkAndProcessSeasonAwards: jest.Mock };
    academySeason: { rolloverSeason: jest.Mock };
    playerWage: { processBirthdayWageUpdates: jest.Mock };
    weatherScheduler: { generateDailyWeather: jest.Mock };
    staffContract: { processExpiredContracts: jest.Mock };
    injuryRecovery: { processDailyInjuryRecovery: jest.Mock };
  };
  let logger: { info: jest.Mock; warn: jest.Mock; error: jest.Mock };

  beforeEach(async () => {
    mocks = {
      trainingRosterLock: { lockRosters: jest.fn().mockResolvedValue(undefined) },
      weeklySettlement: {
        processWeeklySettlement: jest.fn().mockResolvedValue(undefined),
        processFanSettlement: jest.fn().mockResolvedValue(undefined),
      },
      moraleDaily: {
        processWeeklyPowerRating: jest.fn().mockResolvedValue({ powerUpdated: 1 }),
        processDailyMorale: jest.fn().mockResolvedValue({ moraleUpdated: 1 }),
      },
      financeScheduler: {
        processWeeklyFinanceSettlement: jest.fn().mockResolvedValue(undefined),
      },
      seniorDecline: { triggerWeeklyDecline: jest.fn().mockResolvedValue(undefined) },
      seasonTransition: {
        checkAndGeneratePlayoffs: jest.fn().mockResolvedValue(undefined),
        processPlayoffResultsAndSwap: jest.fn().mockResolvedValue(undefined),
        checkAndProcessSeasonStart: jest.fn().mockResolvedValue(undefined),
      },
      leagueAward: {
        checkAndProcessSeasonAwards: jest.fn().mockResolvedValue(undefined),
      },
      academySeason: { rolloverSeason: jest.fn().mockResolvedValue(undefined) },
      playerWage: {
        processBirthdayWageUpdates: jest.fn().mockResolvedValue(undefined),
      },
      weatherScheduler: {
        generateDailyWeather: jest.fn().mockResolvedValue(undefined),
      },
      staffContract: {
        processExpiredContracts: jest
          .fn()
          .mockResolvedValue({ renewed: 0, deactivated: 0 }),
      },
      injuryRecovery: {
        processDailyInjuryRecovery: jest.fn().mockResolvedValue(undefined),
      },
    };
    logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ScheduledTicksProcessor,
        { provide: LOGGER_SERVICE, useValue: logger },
        {
          provide: TrainingRosterLockSchedulerService,
          useValue: mocks.trainingRosterLock,
        },
        { provide: WeeklySettlementService, useValue: mocks.weeklySettlement },
        { provide: MoraleDailyService, useValue: mocks.moraleDaily },
        { provide: FinanceSchedulerService, useValue: mocks.financeScheduler },
        { provide: SeniorDeclineSchedulerService, useValue: mocks.seniorDecline },
        { provide: SeasonTransitionService, useValue: mocks.seasonTransition },
        { provide: LeagueAwardService, useValue: mocks.leagueAward },
        { provide: AcademySeasonService, useValue: mocks.academySeason },
        { provide: PlayerWageSchedulerService, useValue: mocks.playerWage },
        { provide: WeatherSchedulerService, useValue: mocks.weatherScheduler },
        { provide: StaffContractSchedulerService, useValue: mocks.staffContract },
        { provide: InjuryRecoveryService, useValue: mocks.injuryRecovery },
      ],
    }).compile();

    processor = moduleRef.get(ScheduledTicksProcessor);
  });

  const makeJob = (name: string): Job =>
    ({
      id: `repeat:${name}:1700000000000`,
      name,
      attemptsMade: 0,
      data: { tickId: name },
    }) as unknown as Job;

  it('dispatches all 16 scheduled tick ids to their expected handler', async () => {
    const expectedCalls: Record<ScheduledTickId, () => jest.Mock> = {
      'training.roster-lock': () => mocks.trainingRosterLock.lockRosters,
      'weekly.settlement': () => mocks.weeklySettlement.processWeeklySettlement,
      'fan.semiweekly': () => mocks.weeklySettlement.processFanSettlement,
      'power.weekly-refresh': () => mocks.moraleDaily.processWeeklyPowerRating,
      'finance.weekly': () =>
        mocks.financeScheduler.processWeeklyFinanceSettlement,
      'senior-decline.weekly': () => mocks.seniorDecline.triggerWeeklyDecline,
      'season.playoffs': () => mocks.seasonTransition.checkAndGeneratePlayoffs,
      'season.playoff-swap': () =>
        mocks.seasonTransition.processPlayoffResultsAndSwap,
      'season.start': () => mocks.seasonTransition.checkAndProcessSeasonStart,
      'league.award': () => mocks.leagueAward.checkAndProcessSeasonAwards,
      'academy.season-rollover': () => mocks.academySeason.rolloverSeason,
      'morale.daily': () => mocks.moraleDaily.processDailyMorale,
      'player-wage.birthday': () => mocks.playerWage.processBirthdayWageUpdates,
      'weather.daily': () => mocks.weatherScheduler.generateDailyWeather,
      'staff.contracts': () => mocks.staffContract.processExpiredContracts,
      'injury.recovery': () => mocks.injuryRecovery.processDailyInjuryRecovery,
    };

    for (const def of SCHEDULED_TICKS) {
      await processor.process(makeJob(def.id));
      expect(expectedCalls[def.id]()).toHaveBeenCalledTimes(1);
    }
  });

  it('throws on unknown tick name', async () => {
    await expect(processor.process(makeJob('unknown.tick'))).rejects.toThrow(
      'Unknown scheduled tick: unknown.tick',
    );
    expect(logger.error).toHaveBeenCalled();
  });

  it('propagates handler errors so BullMQ retries or records failure', async () => {
    mocks.weeklySettlement.processWeeklySettlement.mockRejectedValueOnce(
      new Error('redis down'),
    );

    await expect(
      processor.process(makeJob('weekly.settlement')),
    ).rejects.toThrow('redis down');
    expect(logger.error).toHaveBeenCalled();
  });
});

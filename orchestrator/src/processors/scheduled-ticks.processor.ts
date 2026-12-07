import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import { LOGGER_SERVICE, PinoLoggerService } from '@goalxi/logger';
import { Job } from 'bullmq';
import { AcademySeasonService } from '../services/academy-season.service';
import { FinanceSchedulerService } from '../scheduler/finance-scheduler.service';
import { InjuryRecoveryService } from '../scheduler/injury-recovery.service';
import { LeagueAwardService } from '../scheduler/league-award.service';
import { MoraleDailyService } from '../scheduler/morale-daily.service';
import { PlayerWageSchedulerService } from '../scheduler/player-wage-scheduler.service';
import { ScheduledTickId } from '../scheduler/scheduled-ticks.constants';
import { SeasonTransitionService } from '../scheduler/season-transition.service';
import { SeniorDeclineSchedulerService } from '../scheduler/senior-decline-scheduler.service';
import { StaffContractSchedulerService } from '../scheduler/staff-contract.scheduler';
import { TrainingRosterLockSchedulerService } from '../scheduler/training-roster-lock.scheduler';
import { WeatherSchedulerService } from '../scheduler/weather-scheduler.service';
import { WeeklySettlementService } from '../scheduler/weekly-settlement.service';

export const SCHEDULED_TICK_IDS_HANDLED: readonly ScheduledTickId[] = [
  'training.roster-lock',
  'weekly.settlement',
  'fan.semiweekly',
  'power.weekly-refresh',
  'finance.weekly',
  'senior-decline.weekly',
  'season.playoffs',
  'season.playoff-swap',
  'season.start',
  'league.award',
  'academy.season-rollover',
  'morale.daily',
  'player-wage.birthday',
  'weather.daily',
  'staff.contracts',
  'injury.recovery',
] as const;

/**
 * Executes low-frequency scheduled ticks persisted in BullMQ (`scheduled-ticks`).
 *
 * Uses `concurrency: 1` so overdue ticks promoted in chronological order
 * after downtime drain sequentially (e.g. Fri 10:00 `training.roster-lock`
 * finishes before Fri 12:00 `weekly.settlement`, and Sun 00:00 awards/swaps
 * finish before Mon 00:00 `season.start`).
 */
@Injectable()
@Processor('scheduled-ticks', { concurrency: 1, lockDuration: 120_000 })
export class ScheduledTicksProcessor extends WorkerHost {
  private readonly handlers: Record<ScheduledTickId, () => Promise<unknown>>;

  constructor(
    @Inject(LOGGER_SERVICE)
    private readonly logger: PinoLoggerService,
    private readonly trainingRosterLock: TrainingRosterLockSchedulerService,
    private readonly weeklySettlement: WeeklySettlementService,
    private readonly moraleDaily: MoraleDailyService,
    private readonly financeScheduler: FinanceSchedulerService,
    private readonly seniorDecline: SeniorDeclineSchedulerService,
    private readonly seasonTransition: SeasonTransitionService,
    private readonly leagueAward: LeagueAwardService,
    private readonly academySeason: AcademySeasonService,
    private readonly playerWage: PlayerWageSchedulerService,
    private readonly weatherScheduler: WeatherSchedulerService,
    private readonly staffContract: StaffContractSchedulerService,
    private readonly injuryRecovery: InjuryRecoveryService,
  ) {
    super();
    this.handlers = {
      'training.roster-lock': () => this.trainingRosterLock.lockRosters(),
      'weekly.settlement': () =>
        this.weeklySettlement.processWeeklySettlement(),
      'fan.semiweekly': () =>
        this.weeklySettlement.processFanSettlement(),
      'power.weekly-refresh': () =>
        this.moraleDaily.processWeeklyPowerRating(),
      'finance.weekly': () =>
        this.financeScheduler.processWeeklyFinanceSettlement(),
      'senior-decline.weekly': () =>
        this.seniorDecline.triggerWeeklyDecline(),
      'season.playoffs': () =>
        this.seasonTransition.checkAndGeneratePlayoffs(),
      'season.playoff-swap': () =>
        this.seasonTransition.processPlayoffResultsAndSwap(),
      'season.start': () =>
        this.seasonTransition.checkAndProcessSeasonStart(),
      'league.award': () => this.leagueAward.checkAndProcessSeasonAwards(),
      'academy.season-rollover': () => this.academySeason.rolloverSeason(),
      'morale.daily': () => this.moraleDaily.processDailyMorale(),
      'player-wage.birthday': () =>
        this.playerWage.processBirthdayWageUpdates(),
      'weather.daily': () => this.weatherScheduler.generateDailyWeather(),
      'staff.contracts': () => this.staffContract.processExpiredContracts(),
      'injury.recovery': () =>
        this.injuryRecovery.processDailyInjuryRecovery(),
    };
  }

  async process(job: Job): Promise<unknown> {
    const tickId = job.name as ScheduledTickId;
    const handler = this.handlers[tickId];

    if (!handler) {
      const error = new Error(`Unknown scheduled tick: ${job.name}`);
      this.logger.error(
        `[ScheduledTicksProcessor] ${error.message} (jobId=${job.id})`,
      );
      throw error;
    }

    const startedAt = Date.now();
    this.logger.info(
      `[ScheduledTicksProcessor] Starting tick ${tickId} (jobId=${job.id}, attempt=${job.attemptsMade + 1})`,
    );

    try {
      const result = await handler();
      const durationMs = Date.now() - startedAt;
      this.logger.info(
        `[ScheduledTicksProcessor] Completed tick ${tickId} in ${durationMs}ms (jobId=${job.id})`,
      );
      return result;
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      this.logger.error(
        `[ScheduledTicksProcessor] Failed tick ${tickId} after ${durationMs}ms (jobId=${job.id}): ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }
}

import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  MatchEntity,
  MatchTacticsEntity,
  MatchEventEntity,
  PlayerEntity,
  InjuryEntity,
  TeamEntity,
  StaffEntity,
  LeagueEntity,
  LeagueStandingEntity,
  SeasonResultEntity,
  StadiumEntity,
  FanEntity,
  FinanceEntity,
  FinanceSeasonSummaryEntity,
  WeatherEntity,
  TacticsPresetEntity,
  PlayerCompetitionStatsEntity,
  PlayerEventEntity,
  TransactionEntity,
  ArchivedSeasonResultEntity,
  ArchivedPlayerCompetitionStatsEntity,
  ArchivedTransactionEntity,
  ArchivedPlayerEventEntity,
  CupEntity,
  CupRoundEntity,
  CupBracketSlotEntity,
  TeamAcademyEntity,
  YouthPlayerEntity,
  YouthFixtureRequestEntity,
  DEFAULT_JOB_OPTIONS,
} from '@goalxi/database';
import { LeagueAwardService } from './league-award.service';
import { WeatherSchedulerService } from './weather-scheduler.service';
import { WeatherService } from './weather.service';
import { InjuryRecoveryService } from './injury-recovery.service';
import { MoraleDailyService } from './morale-daily.service';
import { WeeklySettlementService } from './weekly-settlement.service';
import { MatchSchedulerService } from './match-scheduler.service';

import { SeasonSchedulerService } from './season-scheduler.service';

import { PromotionRelegationService } from './promotion-relegation.service';
import { PlayoffService } from './playoff.service';
import { TeamGeneratorService } from './team-generator.service';
import { FinanceSchedulerService } from './finance-scheduler.service';
import { PlayerWageSchedulerService } from './player-wage-scheduler.service';
import { SeniorDeclineSchedulerService } from './senior-decline-scheduler.service';
import { TrainingRosterLockSchedulerService } from './training-roster-lock.scheduler';
import { StaffContractSchedulerService } from './staff-contract.scheduler';
import { LeagueStandingService } from './league-standing.service';
import { SeasonTransitionService } from './season-transition.service';
import { SeasonArchiveService } from '../services/season-archive.service';
import { FinanceSeasonSummaryService } from '../services/finance-season-summary.service';
import { AcademySeasonService } from '../services/academy-season.service';
import { YouthPoolSchedulerService } from './youth-pool.scheduler';
import { MarketSaleRetentionSchedulerService } from './market-sale-retention.scheduler';
import { MatchSnapshotCompactionSchedulerService } from './match-snapshot-compaction.scheduler';
import { ScheduledTicksService } from './scheduled-ticks.service';
import { ScheduledTicksProcessor } from '../processors/scheduled-ticks.processor';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    BullModule.registerQueue({
      name: 'match-simulation',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: 'match-completion',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    // Cup bracket closeout. Deliberately a SEPARATE queue from
    // `match-completion`: the API's league completion worker also
    // consumes `match-completion`, and two BullMQ workers on one
    // queue compete rather than broadcast — sharing it meant roughly
    // half of all matches were either bracket-advanced-without-
    // settlement or settled-without-bracket-advance. Produced by
    // `MatchSchedulerService.completeMatches` for CUP matches only;
    // consumed by `CupProgressProcessor` (registered in `CupModule`).
    BullModule.registerQueue({
      name: 'cup-progress',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: 'training-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: 'finance-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: 'player-wage',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: 'condition-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: 'construction-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: 'senior-decline-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: 'fan-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    // Produced by `WeeklySettlementService` (5th weekly job) and consumed by
    // `YouthProcessor` in `YouthModule`. The producer and the consumer live in
    // different modules, so the queue has to be registered on BOTH sides —
    // registering it only in `YouthModule` makes Nest fail to resolve the
    // `BullQueue_youth-settlement` token here at boot.
    BullModule.registerQueue({
      name: 'youth-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: 'scheduled-ticks',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    TypeOrmModule.forFeature([
      MatchEntity,
      MatchTacticsEntity,
      MatchEventEntity,
      PlayerEntity,
      InjuryEntity,

      TeamEntity,
      StaffEntity,
      LeagueEntity,
      LeagueStandingEntity,
      SeasonResultEntity,
      StadiumEntity,
      FanEntity,
      FinanceEntity,
      WeatherEntity,
      TacticsPresetEntity,
      PlayerCompetitionStatsEntity,
      PlayerEventEntity,
      TransactionEntity,
      ArchivedSeasonResultEntity,
      ArchivedPlayerCompetitionStatsEntity,
      ArchivedTransactionEntity,
      ArchivedPlayerEventEntity,
      FinanceSeasonSummaryEntity,
      CupEntity,
      CupRoundEntity,
      CupBracketSlotEntity,
      TeamAcademyEntity,
      YouthPlayerEntity,
      YouthFixtureRequestEntity,
    ]),
    NotificationModule,
  ],
  providers: [
    LeagueAwardService,
    WeatherSchedulerService,
    WeatherService,
    InjuryRecoveryService,
    MoraleDailyService,
    WeeklySettlementService,
    MatchSchedulerService,
    // CupSchedulerService intentionally omitted while cup competition is disabled.

    SeasonSchedulerService,

    PromotionRelegationService,
    PlayoffService,
    TeamGeneratorService,
    FinanceSchedulerService,
    PlayerWageSchedulerService,
    SeniorDeclineSchedulerService,
    TrainingRosterLockSchedulerService,
    StaffContractSchedulerService,
    LeagueStandingService,
    SeasonTransitionService,
    SeasonArchiveService,
    FinanceSeasonSummaryService,
    AcademySeasonService,
    YouthPoolSchedulerService,
    MarketSaleRetentionSchedulerService,
    MatchSnapshotCompactionSchedulerService,
    ScheduledTicksService,
    ScheduledTicksProcessor,
  ],
  exports: [
    LeagueAwardService,
    WeatherSchedulerService,
    WeatherService,
    InjuryRecoveryService,
    MoraleDailyService,
    WeeklySettlementService,
    MatchSchedulerService,
    // CupSchedulerService intentionally omitted while cup competition is disabled.

    SeasonSchedulerService,

    PromotionRelegationService,
    PlayoffService,
    TeamGeneratorService,
    FinanceSchedulerService,
    PlayerWageSchedulerService,
    SeniorDeclineSchedulerService,
    TrainingRosterLockSchedulerService,
    StaffContractSchedulerService,
    LeagueStandingService,
    SeasonTransitionService,
    SeasonArchiveService,
    FinanceSeasonSummaryService,
    AcademySeasonService,
    YouthPoolSchedulerService,
    MarketSaleRetentionSchedulerService,
    MatchSnapshotCompactionSchedulerService,
    ScheduledTicksService,
  ],
})
export class SchedulerModule {}

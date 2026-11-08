import { MatchCacheService } from '@/api/match/match-cache.service';
import { MatchCompletionService } from '@/api/match/match-completion.service';
import {
  FanEntity,
  InjuryEntity,
  LeagueStandingEntity,
  MatchEntity,
  MatchEventEntity,
  MatchTacticsEntity,
  PlayerEntity,
  StadiumEntity,
  TeamEntity,
  DEFAULT_JOB_OPTIONS,
} from '@goalxi/database';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FanModule } from '../../../api/fan/fan.module';
import { FinanceModule } from '../../../api/finance/finance.module';
import { NotificationModule } from '../../../api/notification/notification.module';
import { MatchCompletionProcessor } from './match-completion.processor';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'match-completion',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    TypeOrmModule.forFeature([
      MatchEntity,
      LeagueStandingEntity,
      PlayerEntity,
      MatchEventEntity,
      MatchTacticsEntity,
      TeamEntity,
      StadiumEntity,
      FanEntity,
      InjuryEntity,
    ]),
    FanModule,
    FinanceModule,
    NotificationModule,
  ],
  providers: [
    MatchCompletionProcessor,
    MatchCompletionService,
    MatchCacheService,
  ],
  exports: [BullModule],
})
export class MatchCompletionModule {}

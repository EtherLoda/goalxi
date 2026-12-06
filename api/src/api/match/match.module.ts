import {
  CupBracketSlotEntity,
  EventClassDefEntity,
  EventOutcomeDefEntity,
  FanEntity,
  InjuryEntity,
  LeagueEntity,
  LeagueStandingEntity,
  MatchEntity,
  MatchEventEntity,
  MatchTacticsEntity,
  MatchTeamStatsEntity,
  PlayerEntity,
  StadiumEntity,
  TacticsPresetEntity,
  TeamAcademyEntity,
  TeamEntity,
  YouthLeagueEntity,
  YouthPlayerEntity,
  DEFAULT_JOB_OPTIONS,
} from '@goalxi/database';
import { BullModule } from '@nestjs/bullmq';
import { CacheModule } from '@nestjs/cache-manager';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { FanModule } from '../fan/fan.module';
import { FinanceModule } from '../finance/finance.module';
import { LeagueModule } from '../league/league.module';
import { NotificationModule } from '../notification/notification.module';
import {
  EventClassDefController,
  EventOutcomeDefController,
} from './event-definitions.controller';
import { EventDefinitionsService } from './event-definitions.service';
import { MatchCacheService } from './match-cache.service';
import { MatchCompletionService } from './match-completion.service';
import { MatchEventService } from './match-event.service';
import { MatchController } from './match.controller';
import { MatchService } from './match.service';
import { PresetService } from './preset.service';

@Module({
  imports: [
    AuthModule,
    FanModule,
    FinanceModule,
    LeagueModule,
    NotificationModule,
    CacheModule.register(),
    BullModule.registerQueue({
      name: 'match-simulation',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    TypeOrmModule.forFeature([
      MatchEntity,
      MatchTacticsEntity,
      TacticsPresetEntity,
      TeamEntity,
      PlayerEntity,
      LeagueEntity,
      MatchEventEntity,
      MatchTeamStatsEntity,
      CupBracketSlotEntity,
      StadiumEntity,
      // `MatchEntity.youthLeague` is a relation, and TypeORM resolves
      // every relation target at boot. The api runs with
      // `autoLoadEntities: true`, which only knows about entities some
      // module registered via `forFeature`. Nothing injects a
      // `YouthLeagueEntity` repository, so without this entry the
      // connection fails with "Entity metadata for
      // MatchEntity#youthLeague was not found" and the whole api never
      // boots. The relation itself is never queried — the youth
      // subsystem is frozen and holds no rows — but the column stays
      // and the entity has to be registered. Same reason
      // `StadiumEntity` is listed above.
      YouthLeagueEntity,
      TeamAcademyEntity,
      YouthPlayerEntity,
      FanEntity,
      LeagueStandingEntity,
      InjuryEntity,
      // RFC 0002 — Two-Axis Event Coding dictionary tables.
      EventClassDefEntity,
      EventOutcomeDefEntity,
    ]),
  ],
  controllers: [
    MatchController,
    EventClassDefController,
    EventOutcomeDefController,
  ],
  providers: [
    MatchService,
    PresetService,
    MatchEventService,
    MatchCacheService,
    MatchCompletionService,
    EventDefinitionsService,
  ],
  exports: [
    MatchService,
    MatchEventService,
    PresetService,
    MatchCacheService,
    MatchCompletionService,
    EventDefinitionsService,
  ],
})
export class MatchModule {}

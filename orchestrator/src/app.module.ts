import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule as SharedLoggerModule } from '@goalxi/logger';
import { DatabaseConfigService } from './config/database.config';
import { GlobalExceptionFilter } from './common/global-exception.filter';
import { TrainingModule } from './training.module';
import { ConditionModule } from './condition.module';
import { FanModule } from './fan.module';
import { OnboardingModule } from './onboarding.module';
import { PlayerWageModule } from './player-wage.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { TransferModule } from './transfer.module';
import { BootstrapModule } from './bootstrap/bootstrap.module';
import { StadiumConstructionModule } from './stadium-construction.module';
import { SeniorDeclineModule } from './senior-decline.module';
import { YouthModule } from './youth.module';
import { CronLockModule } from './common/cron-lock/cron-lock.service';

const isDevelopmentFromEnv = () =>
  (process.env.NODE_ENV || 'development') === 'development';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
    }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        connection: {
          host: configService.getOrThrow('REDIS_HOST', { infer: true }),
          port: configService.getOrThrow<number>('REDIS_PORT', { infer: true }),
          password: configService.getOrThrow('REDIS_PASSWORD', { infer: true }),
        },
      }),
      inject: [ConfigService],
    }),
    TypeOrmModule.forRootAsync({
      useClass: DatabaseConfigService,
    }),
    // `@Global()` — provides `CronLockService` to every scheduler
    // service without a per-module import. Must be registered before
    // `SchedulerModule` consumes it.
    CronLockModule,
    TrainingModule,
    // Registers `ConditionProcessor`, the weekly form / matchMinutes
    // tick. It was missing here, so `player.form` stayed frozen at its
    // seeded value (the simulator reads it in 5 places) and
    // `matchMinutes` grew without bound. See `condition.module.ts`.
    ConditionModule,
    FanModule,
    OnboardingModule,
    PlayerWageModule,
    SchedulerModule,
    TransferModule,
    BootstrapModule,
    StadiumConstructionModule,
    SeniorDeclineModule,
    // CupModule is intentionally disabled for now (cup competition deferred).
    // RFC 0002: the youth academy Thursday tick. Queues
    // `weekly-youth-<season>-week<n>` alongside the other settlements.
    YouthModule,
    SharedLoggerModule.forRoot({
      level:
        (process.env.APP_LOG_LEVEL as
          | 'fatal'
          | 'error'
          | 'warn'
          | 'info'
          | 'debug'
          | 'trace'
          | undefined) ?? (isDevelopmentFromEnv() ? 'debug' : 'warn'),
      service: 'orchestrator',
      isDevelopment: isDevelopmentFromEnv(),
    }),
  ],
  controllers: [],
  providers: [
    // Global exception filter. Registered as a plain provider; main.ts
    // calls app.useGlobalFilters() to apply it.
    GlobalExceptionFilter,
  ],
})
export class AppModule {}

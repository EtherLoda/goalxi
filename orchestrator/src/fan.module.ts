import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  FanEntity,
  TeamEntity,
  LeagueEntity,
  LeagueStandingEntity,
  StaffEntity,
  DEFAULT_JOB_OPTIONS,
} from '@goalxi/database';
import { NotificationModule } from './notification/notification.module';
import { FanProcessor } from './processors/fan.processor';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'fan-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    TypeOrmModule.forFeature([
      FanEntity,
      TeamEntity,
      LeagueEntity,
      LeagueStandingEntity,
      StaffEntity,
    ]),
    NotificationModule,
  ],
  providers: [FanProcessor],
  exports: [BullModule],
})
export class FanModule {}

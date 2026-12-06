import {
  DEFAULT_JOB_OPTIONS,
  MatchEntity,
  PlayerEntity,
  StaffEntity,
  TacticsPresetEntity,
  TeamAcademyEntity,
  TeamEntity,
  UserEntity,
  YouthPlayerEntity,
  YouthFixtureRequestEntity,
  YouthOfferEntity,
  YouthTrainingLogEntity,
} from '@goalxi/database';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { MailModule } from '../mail/mail.module';
import { NotificationModule } from '../notification/notification.module';
import { StaffsModule } from '../staffs/staffs.module';
import { AcademyController } from './academy.controller';
import { AcademyReportScheduler } from './academy-report.scheduler';
import { AcademyReportService } from './academy-report.service';
import { AcademyService } from './academy.service';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'academy-report',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    TypeOrmModule.forFeature([
      TeamAcademyEntity,
      PlayerEntity,
      YouthPlayerEntity,
      TeamEntity,
      YouthTrainingLogEntity,
      YouthFixtureRequestEntity,
      YouthOfferEntity,
      MatchEntity,
      TacticsPresetEntity,
      UserEntity,
      StaffEntity,
    ]),
    AuthModule,
    MailModule,
    NotificationModule,
    StaffsModule,
  ],
  controllers: [AcademyController],
  providers: [AcademyService, AcademyReportService, AcademyReportScheduler],
  exports: [AcademyService],
})
export class AcademyModule {}
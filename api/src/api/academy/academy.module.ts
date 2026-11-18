import {
  AcademyHallOfFameEntity,
  MatchEntity,
  PlayerEntity,
  StaffEntity,
  TeamAcademyEntity,
  TeamEntity,
  UserEntity,
  YouthPlayerEntity,
  YouthFixtureRequestEntity,
  YouthOfferEntity,
  YouthPromiseEntity,
  YouthTrainingLogEntity,
} from '@goalxi/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { MailModule } from '../mail/mail.module';
import { StaffsModule } from '../staffs/staffs.module';
import { AcademyController } from './academy.controller';
import { AcademyReportService } from './academy-report.service';
import { AcademyService } from './academy.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TeamAcademyEntity,
      PlayerEntity,
      YouthPlayerEntity,
      TeamEntity,
      YouthTrainingLogEntity,
      YouthFixtureRequestEntity,
      YouthOfferEntity,
      YouthPromiseEntity,
      AcademyHallOfFameEntity,
      MatchEntity,
      UserEntity,
      StaffEntity,
    ]),
    AuthModule,
    MailModule,
    StaffsModule,
  ],
  controllers: [AcademyController],
  providers: [AcademyService, AcademyReportService],
  exports: [AcademyService],
})
export class AcademyModule {}
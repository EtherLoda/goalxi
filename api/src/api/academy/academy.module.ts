import {
  AcademyHallOfFameEntity,
  MatchEntity,
  PlayerEntity,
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
    ]),
    AuthModule,
    MailModule,
  ],
  controllers: [AcademyController],
  providers: [AcademyService, AcademyReportService],
  exports: [AcademyService],
})
export class AcademyModule {}
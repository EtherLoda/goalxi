import {
  MatchEntity,
  PlayerEntity,
  TeamAcademyEntity,
  TeamEntity,
  YouthFixtureRequestEntity,
  YouthOfferEntity,
  YouthTrainingLogEntity,
} from '@goalxi/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { AcademyController } from './academy.controller';
import { AcademyService } from './academy.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TeamAcademyEntity,
      PlayerEntity,
      TeamEntity,
      YouthTrainingLogEntity,
      YouthFixtureRequestEntity,
      YouthOfferEntity,
  YouthOfferEntity,
      MatchEntity,
    ]),
    AuthModule,
  ],
  controllers: [AcademyController],
  providers: [AcademyService],
  exports: [AcademyService],
})
export class AcademyModule {}
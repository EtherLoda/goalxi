import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DEFAULT_JOB_OPTIONS,
  MatchEntity,
  PlayerEntity,
  TeamAcademyEntity,
  TeamEntity,
  YouthFixtureRequestEntity,
  YouthTrainingLogEntity,
} from '@goalxi/database';
import { YouthSettlementProcessor } from './processors/youth.processor';

/**
 * RFC 0002 youth academy settlement.
 *
 * One Thursday tick does the whole academy week in a single transaction:
 * resolve the week's fixtures (player invites, the open pool, sparring
 * against a BOT academy), simulate them with the lightweight score model,
 * pay training points to the three training slots, and purge anyone who
 * turned 17. See docs/design/youth-academy-blueprint.md.
 */
@Module({
  imports: [
    BullModule.registerQueue({
      name: 'youth-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    TypeOrmModule.forFeature([
      TeamAcademyEntity,
      YouthTrainingLogEntity,
      YouthFixtureRequestEntity,
      PlayerEntity,
      TeamEntity,
      MatchEntity,
    ]),
  ],
  providers: [YouthSettlementProcessor],
  exports: [BullModule],
})
export class YouthModule {}

import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  PlayerEntity,
  TeamEntity,
  DEFAULT_JOB_OPTIONS,
} from '@goalxi/database';
import { PlayerWageProcessor } from './processors/player-wage.processor';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'player-wage',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    TypeOrmModule.forFeature([PlayerEntity, TeamEntity]),
  ],
  providers: [PlayerWageProcessor],
  exports: [BullModule],
})
export class PlayerWageModule {}

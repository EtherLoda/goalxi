import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  PlayerEntity,
  TeamEntity,
  DEFAULT_JOB_OPTIONS,
} from '@goalxi/database';
import { ConditionProcessor } from './processors/condition.processor';

/**
 * Wires the weekly `matchMinutes` reset.
 *
 * Form now lives in the training settlement (same transaction as
 * stamina and specialised training). This module only closes the
 * match-minutes window after the weekly tick, for every team including
 * BOTs. The queue registration is still required because
 * `WeeklySettlementService` enqueues `condition-settlement` alongside
 * training/construction/fan settlement.
 */
@Module({
  imports: [
    BullModule.registerQueue({
      name: 'condition-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    TypeOrmModule.forFeature([PlayerEntity, TeamEntity]),
  ],
  providers: [ConditionProcessor],
  exports: [BullModule],
})
export class ConditionModule {}

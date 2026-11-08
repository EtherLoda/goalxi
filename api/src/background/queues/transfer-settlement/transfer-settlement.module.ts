import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { DEFAULT_JOB_OPTIONS } from '@goalxi/database';
@Module({
  imports: [
    BullModule.registerQueue({
      name: 'transfer-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
  ],
  exports: [BullModule],
})
export class TransferQueueModule {}

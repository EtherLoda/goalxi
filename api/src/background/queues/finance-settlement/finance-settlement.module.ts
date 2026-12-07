import { BankruptcyModule } from '@/api/bankruptcy/bankruptcy.module';
import { FinanceModule } from '@/api/finance/finance.module';
import { NotificationModule } from '@/api/notification/notification.module';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { FinanceSettlementProcessor } from './finance-settlement.processor';

import { DEFAULT_JOB_OPTIONS } from '@goalxi/database';
@Module({
  imports: [
    BullModule.registerQueue({
      name: 'finance-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    FinanceModule,
    BankruptcyModule,
    NotificationModule,
  ],
  providers: [FinanceSettlementProcessor],
  exports: [BullModule],
})
export class FinanceSettlementModule {}

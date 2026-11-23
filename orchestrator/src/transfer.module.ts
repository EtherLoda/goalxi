import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AuctionEntity,
  FinanceEntity,
  PlayerEntity,
  PlayerEventEntity,
  PlayerTransactionEntity,
  TeamEntity,
  TransactionEntity,
  TransferTransactionEntity,
  TransferMarketSaleEntity,
  DEFAULT_JOB_OPTIONS,
} from '@goalxi/database';
import { TransferProcessor } from './processors/transfer.processor';
import { NotificationModule } from './notification/notification.module';

@Module({
  imports: [
    BullModule.registerQueue({
      name: 'transfer-settlement',
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    }),
    TypeOrmModule.forFeature([
      AuctionEntity,
      FinanceEntity,
      PlayerEntity,
      PlayerEventEntity,
      PlayerTransactionEntity,
      TeamEntity,
      TransactionEntity,
      TransferTransactionEntity,
      TransferMarketSaleEntity,
    ]),
    NotificationModule,
  ],
  providers: [TransferProcessor],
  exports: [BullModule],
})
export class TransferModule {}

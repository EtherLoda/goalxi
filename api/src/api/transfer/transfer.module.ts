import {
  AuctionEntity,
  PlayerEntity,
  PlayerEventEntity,
  PlayerTransactionEntity,
  TeamEntity,
  TransferMarketSaleEntity,
  TransferTransactionEntity,
  TransferWatchEntity,
} from '@goalxi/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransferQueueModule } from '../../background/queues/transfer-settlement/transfer-settlement.module';
import { AuthModule } from '../auth/auth.module';
import { FinanceModule } from '../finance/finance.module';
import { NotificationModule } from '../notification/notification.module';
import { AuctionService } from './auction.service';
import { TransferCompareService } from './transfer-compare.service';
import { TransferController } from './transfer.controller';
import { TransferWatchService } from './transfer-watch.service';
import { TransferShortlistService } from './transfer-shortlist.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PlayerTransactionEntity,
      PlayerEventEntity,
      AuctionEntity,
      PlayerEntity,
      TeamEntity,
      TransferTransactionEntity,
      TransferMarketSaleEntity,
      TransferWatchEntity,
    ]),
    AuthModule,
    FinanceModule,
    TransferQueueModule,
    NotificationModule,
  ],
  controllers: [TransferController],
  providers: [AuctionService, TransferCompareService, TransferWatchService, TransferShortlistService],
  exports: [AuctionService],
})
export class TransferModule {}

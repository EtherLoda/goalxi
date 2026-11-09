import {
  AuctionEntity,
  BankruptcyEventEntity,
  FinanceEntity,
  TeamEntity,
  TransactionEntity,
  TransferTransactionEntity,
  UserEntity,
} from '@goalxi/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '../mail/mail.module';
import { BankruptcyAuctionService } from './bankruptcy-auction.service';
import { BankruptcyMailRetryService } from './bankruptcy-mail-retry.service';
import { BankruptcyService } from './bankruptcy.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TeamEntity,
      UserEntity,
      BankruptcyEventEntity,
      FinanceEntity,
      TransactionEntity,
      AuctionEntity,
      TransferTransactionEntity,
    ]),
    MailModule,
  ],
  providers: [
    BankruptcyService,
    BankruptcyAuctionService,
    BankruptcyMailRetryService,
  ],
  exports: [BankruptcyService],
})
export class BankruptcyModule {}

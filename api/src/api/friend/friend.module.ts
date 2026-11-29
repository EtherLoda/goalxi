import { AuthModule } from '@/api/auth/auth.module';
import { MailModule } from '@/api/mail/mail.module';
import { NotificationModule } from '@/api/notification/notification.module';
import {
  FriendshipEntity,
  MailBlockEntity,
  TeamEntity,
  UserEntity,
} from '@goalxi/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FriendController } from './friend.controller';
import { FriendService } from './friend.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FriendshipEntity,
      UserEntity,
      TeamEntity,
      MailBlockEntity,
    ]),
    AuthModule,
    MailModule,
    NotificationModule,
  ],
  controllers: [FriendController],
  providers: [FriendService],
  exports: [FriendService],
})
export class FriendModule {}

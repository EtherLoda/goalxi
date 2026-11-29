import { AuthModule } from '@/api/auth/auth.module';
import {
  FriendshipEntity,
  MailBlockEntity,
  MailMessageEntity,
  MailMessageReferenceEntity,
  MailThreadEntity,
  MailThreadParticipantEntity,
  MatchEntity,
  PlayerEntity,
  TeamEntity,
  UserEntity,
} from '@goalxi/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailAdminController } from './mail-admin.controller';
import { MailBotService } from './mail-bot.service';
import { MailMessageService } from './mail-message.service';
import { MailPermissionService } from './mail-permission.service';
import { MailRateLimitService } from './mail-rate-limit.service';
import { MailReferenceService } from './mail-reference.service';
import { MailSystemService } from './mail-system.service';
import { MailThreadService } from './mail-thread.service';
import { MailController } from './mail.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MailThreadEntity,
      MailThreadParticipantEntity,
      MailMessageEntity,
      MailMessageReferenceEntity,
      MailBlockEntity,
      FriendshipEntity,
      UserEntity,
      PlayerEntity,
      MatchEntity,
      TeamEntity,
    ]),
    AuthModule,
  ],
  controllers: [MailController, MailAdminController],
  providers: [
    MailThreadService,
    MailMessageService,
    MailPermissionService,
    MailBotService,
    MailRateLimitService,
    MailReferenceService,
    MailSystemService,
  ],
  exports: [MailThreadService, MailSystemService, MailBotService],
})
export class MailModule {}

import { ErrorCode } from '@/constants/error-code.constant';
import { ValidationException } from '@/exceptions/validation.exception';
import {
  MailMessageEntity,
  MailThreadParticipantEntity,
  Uuid,
} from '@goalxi/database';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  MailMarkAllReadResponseDto,
  MailMarkReadResponseDto,
  SendMessageResponseDto,
} from './dto/mail.res.dto';
import { SendMessageReqDto } from './dto/send-message.req.dto';
import { MailPermissionService } from './mail-permission.service';
import { MailRateLimitService } from './mail-rate-limit.service';
import { MailReferenceService } from './mail-reference.service';
import { MailThreadService } from './mail-thread.service';

@Injectable()
export class MailMessageService {
  constructor(
    @InjectRepository(MailThreadParticipantEntity)
    private readonly participantRepository: Repository<MailThreadParticipantEntity>,
    private readonly dataSource: DataSource,
    private readonly threadService: MailThreadService,
    private readonly permissionService: MailPermissionService,
    private readonly rateLimitService: MailRateLimitService,
    private readonly referenceService: MailReferenceService,
  ) {}

  async sendMessage(
    userId: Uuid,
    threadId: number,
    dto: SendMessageReqDto,
  ): Promise<SendMessageResponseDto> {
    const body = dto.body.trim();
    if (!body) {
      throw new ValidationException(ErrorCode.M009);
    }

    const context = await this.threadService.getThreadContext(userId, threadId);
    if (context.thread.kind === 'SYSTEM') {
      throw new ValidationException(ErrorCode.M006);
    }

    const other = await this.participantRepository
      .createQueryBuilder('participant')
      .where('participant.thread_id = :threadId', { threadId })
      .andWhere('participant.user_id != :userId', { userId })
      .withDeleted()
      .getOne();

    if (!other) {
      throw new ForbiddenException({ errorCode: ErrorCode.M002 });
    }

    await this.permissionService.assertCanSend(userId, other.userId);
    const resolved = await this.referenceService.resolve(body);
    await this.rateLimitService.assertMessage(userId, other.userId);

    const message = await this.dataSource.transaction(async (manager) => {
      const saved = await manager.save(MailMessageEntity, {
        threadId,
        senderId: userId,
        senderRole: 'USER',
        body,
      });

      await this.referenceService.persist(
        manager,
        saved.id,
        resolved.references,
      );

      await manager.query(
        `UPDATE "mail_thread"
         SET "message_count" = "message_count" + 1,
             "last_message_at" = $2,
             "last_message_preview" = $3,
             "updated_at" = CURRENT_TIMESTAMP
         WHERE "id" = $1`,
        [threadId, saved.createdAt ?? new Date(), resolved.preview],
      );

      await manager.query(
        `INSERT INTO "mail_thread_participant"
           ("thread_id", "user_id", "unread_count", "deleted_at")
         VALUES ($1, $2, 1, NULL)
         ON CONFLICT ("thread_id", "user_id")
         DO UPDATE SET
           "deleted_at" = NULL,
           "unread_count" = "mail_thread_participant"."unread_count" + 1,
           "updated_at" = CURRENT_TIMESTAMP`,
        [threadId, other.userId],
      );

      await manager.query(
        `UPDATE "mail_thread_participant"
         SET "deleted_at" = NULL, "updated_at" = CURRENT_TIMESTAMP
         WHERE "thread_id" = $1 AND "user_id" = $2`,
        [threadId, userId],
      );

      return saved;
    });

    const [messageDto] = await this.threadService.mapMessages([message]);
    const thread = await this.threadService.getThreadSummary(userId, threadId);

    return { message: messageDto, thread };
  }

  async markRead(
    userId: Uuid,
    threadId: number,
  ): Promise<MailMarkReadResponseDto> {
    await this.threadService.getThreadContext(userId, threadId);

    await this.participantRepository.update(
      { threadId, userId },
      { unreadCount: 0, lastReadAt: new Date() },
    );

    return { threadId, unreadCount: 0 };
  }

  async markAllRead(userId: Uuid): Promise<MailMarkAllReadResponseDto> {
    const result = await this.participantRepository
      .createQueryBuilder()
      .update(MailThreadParticipantEntity)
      .set({ unreadCount: 0, lastReadAt: new Date() })
      .where('user_id = :userId', { userId })
      .andWhere('unread_count > 0')
      .andWhere('deleted_at IS NULL')
      .execute();

    return { updated: result.affected ?? 0 };
  }

  async unreadCount(userId: Uuid): Promise<number> {
    return this.threadService.getUnreadCount(userId);
  }
}

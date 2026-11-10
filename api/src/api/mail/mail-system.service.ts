import { ErrorCode } from '@/constants/error-code.constant';
import { ValidationException } from '@/exceptions/validation.exception';
import {
  MailMessageEntity,
  MailSeverity,
  UserEntity,
  Uuid,
} from '@goalxi/database';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { SendSystemMailResponseDto } from './dto/mail.res.dto';
import { SendSystemMailReqDto } from './dto/send-system-mail.req.dto';
import { MailBotService } from './mail-bot.service';
import { MailRateLimitService } from './mail-rate-limit.service';
import { MailReferenceService } from './mail-reference.service';

class DuplicateSystemMailError extends Error {}

export interface SendAutomatedMailInput {
  userIds: Uuid[];
  subject: string;
  body: string;
  /**
   * Full per-recipient dedupe key. Unlike the admin endpoint, the caller
   * already knows the recipient (bankruptcy events are per team/user), so
   * this is NOT suffixed with the user id again.
   */
  dedupeKey?: string | null;
  severity?: MailSeverity;
}

export interface SendAutomatedMailResult extends SendSystemMailResponseDto {
  threadIds: string[];
}

@Injectable()
export class MailSystemService {
  private readonly logger = new Logger(MailSystemService.name);

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly dataSource: DataSource,
    private readonly rateLimitService: MailRateLimitService,
    private readonly referenceService: MailReferenceService,
    private readonly botService: MailBotService,
  ) {}

  async send(
    adminId: Uuid,
    dto: SendSystemMailReqDto,
  ): Promise<SendSystemMailResponseDto> {
    const subject = dto.subject.trim();
    const body = dto.body.trim();
    if (!subject || !body) {
      throw new ValidationException(ErrorCode.M009);
    }

    const userIds = Array.from(new Set(dto.userIds)) as Uuid[];
    await this.rateLimitService.assertSystem(adminId, userIds.length);

    const result = await this.deliver({
      senderId: adminId,
      userIds,
      subject,
      body,
      dedupeKey: dto.dedupeKey ? `${dto.dedupeKey}` : null,
      appendUserIdToDedupeKey: true,
      severity: 'info',
    });
    return {
      sent: result.sent,
      skipped: result.skipped,
      failed: result.failed,
    };
  }

  /**
   * System mail for automated product events (bankruptcy warnings etc.).
   * The thread has no human sender and does not consume an admin's rate
   * limit.
   */
  async sendAutomated(
    input: SendAutomatedMailInput,
  ): Promise<SendAutomatedMailResult> {
    const subject = input.subject.trim();
    const body = input.body.trim();
    if (!subject || !body) {
      throw new ValidationException(ErrorCode.M009);
    }

    return this.deliver({
      senderId: null,
      userIds: Array.from(new Set(input.userIds)),
      subject,
      body,
      dedupeKey: input.dedupeKey ?? null,
      appendUserIdToDedupeKey: false,
      severity: input.severity ?? 'info',
    });
  }

  private async deliver(input: {
    senderId: Uuid | null;
    userIds: Uuid[];
    subject: string;
    body: string;
    dedupeKey: string | null;
    appendUserIdToDedupeKey: boolean;
    severity: MailSeverity;
  }): Promise<SendAutomatedMailResult> {
    const { subject, body, userIds, senderId, severity } = input;
    const resolved = await this.referenceService.resolve(body);
    const botUserIds = await this.botService.getBotUserIds(userIds);

    let sent = 0;
    let skipped = 0;
    const failed: Array<{ userId: string; reason: string }> = [];
    const threadIds: string[] = [];

    for (const userId of userIds) {
      // BOT managers are not people and must never receive mail.
      if (botUserIds.has(userId)) {
        skipped += 1;
        continue;
      }

      const user = await this.userRepository.findOne({
        where: { id: userId },
        select: ['id', 'deletedAt'],
        withDeleted: true,
      });

      if (!user || user.deletedAt) {
        skipped += 1;
        continue;
      }

      const dedupeKey = input.dedupeKey
        ? input.appendUserIdToDedupeKey
          ? `${input.dedupeKey}:${userId}`
          : input.dedupeKey
        : null;

      try {
        await this.dataSource.transaction(async (manager) => {
          const inserted: Array<{ id: string }> = await manager.query(
            `INSERT INTO "mail_thread"
               ("kind", "subject", "sent_by_user_id", "dedupe_key",
                "last_message_at", "last_message_preview", "message_count",
                "severity")
             VALUES ('SYSTEM', $1, $2, $3, $4, $5, 1, $6)
             ON CONFLICT DO NOTHING
             RETURNING "id"`,
            [
              subject,
              senderId,
              dedupeKey,
              new Date(),
              resolved.preview,
              severity,
            ],
          );

          if (inserted.length === 0) {
            throw new DuplicateSystemMailError();
          }

          const threadId = inserted[0].id;
          threadIds.push(threadId);

          await manager.query(
            `INSERT INTO "mail_thread_participant"
               ("thread_id", "user_id", "unread_count", "deleted_at")
             VALUES ($1, $2, 1, NULL)
             ON CONFLICT ("thread_id", "user_id")
             DO UPDATE SET
               "deleted_at" = NULL,
               "unread_count" = "mail_thread_participant"."unread_count" + 1,
               "updated_at" = CURRENT_TIMESTAMP`,
            [threadId, userId],
          );

          const message = await manager.save(MailMessageEntity, {
            threadId: threadId as Uuid,
            senderId: null,
            senderRole: 'SYSTEM',
            body,
          });

          await this.referenceService.persist(
            manager,
            message.id,
            resolved.references,
          );
        });

        sent += 1;
      } catch (error) {
        if (error instanceof DuplicateSystemMailError) {
          skipped += 1;
          continue;
        }

        this.logger.error(
          `System mail failed for user ${userId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          error instanceof Error ? error.stack : undefined,
        );
        failed.push({ userId, reason: 'internal_error' });
      }
    }

    return { sent, skipped, failed, threadIds };
  }
}

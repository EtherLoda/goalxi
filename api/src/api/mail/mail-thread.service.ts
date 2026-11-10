import { ErrorCode } from '@/constants/error-code.constant';
import { ValidationException } from '@/exceptions/validation.exception';
import { paginate } from '@/utils/offset-pagination';
import {
  MailBlockEntity,
  MailMessageEntity,
  MailMessageReferenceEntity,
  MailThreadEntity,
  MailThreadParticipantEntity,
  UserEntity,
  Uuid,
} from '@goalxi/database';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { CreateThreadReqDto } from './dto/create-thread.req.dto';
import { GetThreadReqDto } from './dto/get-thread.req.dto';
import { ListThreadsReqDto } from './dto/list-threads.req.dto';
import {
  CreateThreadResponseDto,
  MailMessageDto,
  MailParticipantDto,
  MailThreadDetailResponseDto,
  MailThreadListResponseDto,
  MailThreadSummaryDto,
} from './dto/mail.res.dto';
import { MailPermissionService } from './mail-permission.service';
import { MailRateLimitService } from './mail-rate-limit.service';
import { MailReferenceService } from './mail-reference.service';
import {
  MAIL_LIST_PAGE_SIZE,
  MAIL_MESSAGE_PAGE_MAX,
  MAIL_MESSAGE_PAGE_SIZE,
  MailThreadFilter,
} from './mail.constants';

interface ThreadContext {
  thread: MailThreadEntity;
  participant: MailThreadParticipantEntity;
}

@Injectable()
export class MailThreadService {
  constructor(
    @InjectRepository(MailThreadEntity)
    private readonly threadRepository: Repository<MailThreadEntity>,
    @InjectRepository(MailThreadParticipantEntity)
    private readonly participantRepository: Repository<MailThreadParticipantEntity>,
    @InjectRepository(MailMessageEntity)
    private readonly messageRepository: Repository<MailMessageEntity>,
    @InjectRepository(MailMessageReferenceEntity)
    private readonly referenceRepository: Repository<MailMessageReferenceEntity>,
    @InjectRepository(MailBlockEntity)
    private readonly blockRepository: Repository<MailBlockEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly dataSource: DataSource,
    private readonly permissionService: MailPermissionService,
    private readonly rateLimitService: MailRateLimitService,
    private readonly referenceService: MailReferenceService,
  ) {}

  async listThreads(
    userId: Uuid,
    dto: ListThreadsReqDto,
  ): Promise<MailThreadListResponseDto> {
    const limit = Math.min(
      dto.limit ?? MAIL_LIST_PAGE_SIZE,
      MAIL_MESSAGE_PAGE_MAX,
    );
    const pageOptions = Object.assign(Object.create(dto), dto, { limit });

    const qb = this.participantRepository
      .createQueryBuilder('participant')
      .innerJoinAndSelect('participant.thread', 'thread')
      .where('participant.user_id = :userId', { userId })
      .andWhere('participant.deleted_at IS NULL')
      .orderBy('thread.lastMessageAt', 'DESC')
      .addOrderBy('thread.id', 'DESC');

    switch (dto.filter) {
      case MailThreadFilter.UNREAD:
        qb.andWhere('participant.unread_count > 0');
        break;
      case MailThreadFilter.DIRECT:
        qb.andWhere('thread.kind = :kind', { kind: 'DIRECT' });
        break;
      case MailThreadFilter.SYSTEM:
        qb.andWhere('thread.kind = :kind', { kind: 'SYSTEM' });
        break;
      default:
        break;
    }

    const [rows, pagination] = await paginate(qb, pageOptions);
    const items = await this.toSummaries(userId, rows);
    const unreadCount = await this.getUnreadCount(userId);

    return {
      items,
      meta: {
        page: pagination.currentPage,
        limit: pagination.limit,
        total: pagination.totalRecords,
        totalPages: pagination.totalPages,
        unreadCount,
      },
    };
  }

  async getThreadDetail(
    userId: Uuid,
    threadId: Uuid,
    dto: GetThreadReqDto,
  ): Promise<MailThreadDetailResponseDto> {
    const context = await this.getThreadContext(userId, threadId);
    const limit = Math.min(
      dto.limit ?? MAIL_MESSAGE_PAGE_SIZE,
      MAIL_MESSAGE_PAGE_MAX,
    );

    const qb = this.messageRepository
      .createQueryBuilder('message')
      .where('message.thread_id = :threadId', { threadId })
      .andWhere('message.deleted_at IS NULL')
      .orderBy('message.created_at', 'DESC')
      .addOrderBy('message.id', 'DESC')
      .take(limit + 1);

    if (dto.before) {
      // Row-value comparison keeps ordering stable when two messages share
      // a timestamp. An unknown cursor simply yields an empty page.
      qb.andWhere(
        `(message.created_at, message.id) < (
          SELECT cursor.created_at, cursor.id
          FROM "mail_message" cursor
          WHERE cursor.id = :before AND cursor.thread_id = :threadId
        )`,
        { before: dto.before },
      );
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).reverse();
    const messages = await this.mapMessages(page);
    const thread = await this.toSummary(userId, context);

    return {
      thread,
      messages,
      hasMore,
      nextBefore: hasMore ? page[0].id : null,
    };
  }

  async createDirectThread(
    userId: Uuid,
    dto: CreateThreadReqDto,
  ): Promise<CreateThreadResponseDto> {
    const recipientId = dto.recipientId as Uuid;
    const subject = dto.subject.trim();
    const body = dto.body.trim();

    if (!subject || !body) {
      throw new ValidationException(ErrorCode.M009);
    }

    await this.permissionService.assertCanSend(userId, recipientId);
    const resolved = await this.referenceService.resolve(body);
    await this.rateLimitService.assertNewThread(userId, recipientId);

    const now = new Date();
    const directKey = [userId, recipientId].sort().join(':');

    return this.dataSource.transaction(async (manager) => {
      const inserted: Array<{ id: string }> = await manager.query(
        `INSERT INTO "mail_thread"
           ("kind", "subject", "direct_key", "created_by_user_id",
            "last_message_at", "last_message_preview", "message_count")
         VALUES ('DIRECT', $1, $2, $3, $4, $5, 1)
         ON CONFLICT DO NOTHING
         RETURNING "id"`,
        [subject, directKey, userId, now, resolved.preview],
      );

      let threadId: string;
      let created = false;

      if (inserted.length > 0) {
        threadId = inserted[0].id;
        created = true;
      } else {
        const existing = await manager
          .getRepository(MailThreadEntity)
          .findOne({ where: { directKey } });

        if (!existing) {
          throw new NotFoundException({ errorCode: ErrorCode.M001 });
        }

        threadId = existing.id;
        await manager.query(
          `UPDATE "mail_thread"
           SET "message_count" = "message_count" + 1,
               "last_message_at" = $2,
               "last_message_preview" = $3,
               "updated_at" = CURRENT_TIMESTAMP
           WHERE "id" = $1`,
          [threadId, now, resolved.preview],
        );
      }

      await manager.query(
        `INSERT INTO "mail_thread_participant"
           ("thread_id", "user_id", "unread_count", "deleted_at")
         VALUES ($1, $2, 0, NULL)
         ON CONFLICT ("thread_id", "user_id")
         DO UPDATE SET "deleted_at" = NULL, "updated_at" = CURRENT_TIMESTAMP`,
        [threadId, userId],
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
        [threadId, recipientId],
      );

      const message = await manager.save(MailMessageEntity, {
        threadId: threadId as Uuid,
        senderId: userId,
        senderRole: 'USER',
        body,
      });
      await this.referenceService.persist(
        manager,
        message.id,
        resolved.references,
      );

      return {
        threadId,
        messageId: message.id,
        created,
      };
    });
  }

  async deleteThread(userId: Uuid, threadId: Uuid): Promise<void> {
    await this.getThreadContext(userId, threadId);

    await this.participantRepository.update(
      { threadId, userId },
      { deletedAt: new Date() },
    );
  }

  async getThreadSummary(
    userId: Uuid,
    threadId: Uuid,
  ): Promise<MailThreadSummaryDto> {
    const context = await this.getThreadContext(userId, threadId);
    return this.toSummary(userId, context);
  }

  async getUnreadCount(userId: Uuid): Promise<number> {
    const result = await this.participantRepository
      .createQueryBuilder('participant')
      .select('COALESCE(SUM(participant.unread_count), 0)', 'count')
      .where('participant.user_id = :userId', { userId })
      .andWhere('participant.deleted_at IS NULL')
      .getRawOne<{ count: string }>();

    return Number(result?.count ?? 0);
  }

  async getThreadContext(userId: Uuid, threadId: Uuid): Promise<ThreadContext> {
    const participant = await this.participantRepository.findOne({
      where: { threadId, userId },
    });

    if (!participant) {
      const threadExists = await this.threadRepository.exist({
        where: { id: threadId },
      });
      if (!threadExists) {
        throw new NotFoundException({ errorCode: ErrorCode.M001 });
      }
      throw new ForbiddenException({ errorCode: ErrorCode.M002 });
    }

    const thread = await this.threadRepository.findOne({
      where: { id: threadId },
    });
    if (!thread) {
      throw new NotFoundException({ errorCode: ErrorCode.M001 });
    }

    return { thread, participant };
  }

  private async toSummaries(
    userId: Uuid,
    rows: MailThreadParticipantEntity[],
  ): Promise<MailThreadSummaryDto[]> {
    if (rows.length === 0) {
      return [];
    }

    const threadIds = rows.map((row) => row.threadId);
    const others = await this.participantRepository
      .createQueryBuilder('participant')
      .where('participant.thread_id IN (:...threadIds)', { threadIds })
      .andWhere('participant.user_id != :userId', { userId })
      .withDeleted()
      .getMany();

    const otherByThread = new Map(
      others.map((row) => [row.threadId, row] as const),
    );
    const otherIds = others.map((row) => row.userId);
    const [users, blocked] = await Promise.all([
      this.loadUsers(otherIds),
      this.loadBlockedUserIds(userId, otherIds),
    ]);

    return rows.map((row) => {
      const thread = row.thread;
      const other = otherByThread.get(row.threadId);
      const otherUser = other ? users.get(other.userId) : undefined;
      const canReply =
        thread.kind === 'DIRECT' &&
        Boolean(other) &&
        Boolean(otherUser) &&
        !otherUser?.deletedAt &&
        !blocked.has(other?.userId ?? '');

      return {
        id: thread.id,
        kind: thread.kind,
        severity: thread.severity,
        subject: thread.subject,
        preview: thread.lastMessagePreview,
        messageCount: thread.messageCount,
        lastMessageAt: thread.lastMessageAt,
        createdAt: thread.createdAt,
        unreadCount: row.unreadCount,
        canReply,
        otherParticipant:
          other && otherUser
            ? {
                ...this.permissionService.toUserDto(otherUser),
                unreadCount: other.unreadCount,
              }
            : null,
      };
    });
  }

  private async toSummary(
    userId: Uuid,
    context: ThreadContext,
  ): Promise<MailThreadSummaryDto> {
    const { thread, participant } = context;
    let otherParticipant: MailParticipantDto | null = null;
    let canReply = false;

    if (thread.kind === 'DIRECT') {
      const other = await this.participantRepository
        .createQueryBuilder('participant')
        .where('participant.thread_id = :threadId', { threadId: thread.id })
        .andWhere('participant.user_id != :userId', { userId })
        .withDeleted()
        .getOne();

      if (other) {
        const user = await this.userRepository.findOne({
          where: { id: other.userId },
          withDeleted: true,
        });
        if (user) {
          otherParticipant = {
            ...this.permissionService.toUserDto(user),
            unreadCount: other.unreadCount,
          };
          canReply =
            !user.deletedAt &&
            !(await this.permissionService.hasBlockBetween(
              userId,
              other.userId,
            ));
        }
      }
    }

    return {
      id: thread.id,
      kind: thread.kind,
      severity: thread.severity,
      subject: thread.subject,
      preview: thread.lastMessagePreview,
      messageCount: thread.messageCount,
      lastMessageAt: thread.lastMessageAt,
      createdAt: thread.createdAt,
      unreadCount: participant.unreadCount,
      canReply,
      otherParticipant,
    };
  }

  async mapMessages(messages: MailMessageEntity[]): Promise<MailMessageDto[]> {
    if (messages.length === 0) {
      return [];
    }

    const messageIds = messages.map((message) => message.id);
    const senderIds = Array.from(
      new Set(
        messages
          .map((message) => message.senderId)
          .filter((id): id is Uuid => Boolean(id)),
      ),
    );

    const [references, senders] = await Promise.all([
      this.referenceRepository.find({
        where: { messageId: In(messageIds) },
        order: { ordinal: 'ASC' },
      }),
      this.loadUsers(senderIds),
    ]);

    const referencesByMessage = new Map<string, MailMessageReferenceEntity[]>();
    for (const reference of references) {
      const list = referencesByMessage.get(reference.messageId) ?? [];
      list.push(reference);
      referencesByMessage.set(reference.messageId, list);
    }

    return messages.map((message) => ({
      id: message.id,
      threadId: message.threadId,
      senderId: message.senderId,
      senderRole: message.senderRole,
      sender: message.senderId
        ? (() => {
            const sender = senders.get(message.senderId);
            return sender ? this.permissionService.toUserDto(sender) : null;
          })()
        : null,
      body: message.body,
      references: (referencesByMessage.get(message.id) ?? []).map(
        (reference) => ({
          type: reference.refType,
          id: reference.refId,
          label: reference.label,
          ordinal: reference.ordinal,
        }),
      ),
      createdAt: message.createdAt,
    }));
  }

  private async loadUsers(ids: Uuid[]): Promise<Map<string, UserEntity>> {
    if (ids.length === 0) {
      return new Map();
    }

    const users = await this.userRepository
      .createQueryBuilder('user')
      .where('user.id IN (:...ids)', { ids })
      .withDeleted()
      .getMany();

    return new Map(users.map((user) => [user.id, user] as const));
  }

  private async loadBlockedUserIds(
    userId: Uuid,
    otherIds: Uuid[],
  ): Promise<Set<string>> {
    if (otherIds.length === 0) {
      return new Set();
    }

    const blocks = await this.blockRepository
      .createQueryBuilder('block')
      .where(
        `(block.blocker_id = :userId AND block.blocked_id IN (:...otherIds))
         OR (block.blocked_id = :userId AND block.blocker_id IN (:...otherIds))`,
        { userId, otherIds },
      )
      .getMany();

    return new Set(
      blocks.map((block) =>
        block.blockerId === userId ? block.blockedId : block.blockerId,
      ),
    );
  }
}

import { NotificationRedisService, NotificationType } from '@/api/notification/notification-redis.service';
import { MailBotService } from '@/api/mail/mail-bot.service';
import { Uuid } from '@/common/types/common.type';
import {
  canonicalFriendPair,
  FriendshipEntity,
  FriendshipStatus,
  MailBlockEntity,
  TeamEntity,
  UserEntity,
} from '@goalxi/database';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { SendFriendRequestDto } from './dto/friend.req.dto';
import {
  FriendItemResDto,
  FriendManagerDto,
  FriendRequestItemResDto,
  FriendRequestsListResDto,
  FriendStatusResDto,
  FriendTeamDto,
} from './dto/friend.res.dto';

@Injectable()
export class FriendService {
  constructor(
    @InjectRepository(FriendshipEntity)
    private readonly friendshipRepository: Repository<FriendshipEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(TeamEntity)
    private readonly teamRepository: Repository<TeamEntity>,
    @InjectRepository(MailBlockEntity)
    private readonly blockRepository: Repository<MailBlockEntity>,
    private readonly botService: MailBotService,
    private readonly notificationRedis: NotificationRedisService,
  ) {}

  private counterpartyId(row: FriendshipEntity, viewerId: Uuid): Uuid {
    return row.userLowId === viewerId ? row.userHighId : row.userLowId;
  }

  private async hasBlockBetween(userAId: Uuid, userBId: Uuid): Promise<boolean> {
    const block = await this.blockRepository.findOne({
      where: [
        { blockerId: userAId, blockedId: userBId },
        { blockerId: userBId, blockedId: userAId },
      ],
      select: ['blockerId', 'blockedId'],
    });
    return Boolean(block);
  }

  private toManagerDto(user: UserEntity): FriendManagerDto {
    return {
      id: user.id,
      username: user.username,
      displayName: user.nickname?.trim() || user.username,
      avatar: user.avatar || null,
      supporterLevel: user.supporterLevel ?? 0,
    };
  }

  private toTeamDto(team: TeamEntity): FriendTeamDto {
    return {
      id: team.id,
      name: team.name,
      shortCode: team.shortCode,
      logoUrl: team.logoUrl || null,
      leagueId: team.leagueId ?? null,
      leagueName: team.league?.name ?? null,
    };
  }

  private async loadProfilesWithTeams(
    userIds: Uuid[],
  ): Promise<Map<Uuid, { manager: FriendManagerDto; team: FriendTeamDto | null }>> {
    const uniqueIds = Array.from(new Set(userIds));
    const result = new Map<
      Uuid,
      { manager: FriendManagerDto; team: FriendTeamDto | null }
    >();
    if (uniqueIds.length === 0) return result;

    const [users, teams] = await Promise.all([
      this.userRepository.find({
        where: { id: In(uniqueIds) },
      }),
      this.teamRepository.find({
        where: { userId: In(uniqueIds), isBot: false },
        relations: { league: true },
      }),
    ]);

    const teamByUserId = new Map<string, FriendTeamDto>();
    for (const team of teams) {
      if (team.userId && !teamByUserId.has(team.userId)) {
        teamByUserId.set(team.userId, this.toTeamDto(team));
      }
    }

    for (const user of users) {
      result.set(user.id, {
        manager: this.toManagerDto(user),
        team: teamByUserId.get(user.id) ?? null,
      });
    }

    return result;
  }

  private async getDisplayName(userId: Uuid): Promise<string> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      select: ['id', 'username', 'nickname'],
    });
    if (!user) return '';
    return user.nickname?.trim() || user.username;
  }

  async listFriends(viewerId: Uuid): Promise<FriendItemResDto[]> {
    const rows = await this.friendshipRepository
      .createQueryBuilder('f')
      .where('f.status = :status', { status: FriendshipStatus.ACCEPTED })
      .andWhere('(f.user_low_id = :viewerId OR f.user_high_id = :viewerId)', {
        viewerId,
      })
      .orderBy('COALESCE(f.responded_at, f.created_at)', 'DESC')
      .getMany();

    const otherIds = rows.map((row) => this.counterpartyId(row, viewerId));
    const profiles = await this.loadProfilesWithTeams(otherIds);

    const items: FriendItemResDto[] = [];
    for (const row of rows) {
      const otherId = this.counterpartyId(row, viewerId);
      const profile = profiles.get(otherId);
      if (!profile) continue;
      items.push({
        friendshipId: row.id,
        since: row.respondedAt ?? row.createdAt,
        manager: profile.manager,
        team: profile.team,
      });
    }
    return items;
  }

  async listRequests(viewerId: Uuid): Promise<FriendRequestsListResDto> {
    const rows = await this.friendshipRepository
      .createQueryBuilder('f')
      .where('f.status = :status', { status: FriendshipStatus.PENDING })
      .andWhere('(f.user_low_id = :viewerId OR f.user_high_id = :viewerId)', {
        viewerId,
      })
      .orderBy('f.created_at', 'DESC')
      .getMany();

    const otherIds = rows.map((row) => this.counterpartyId(row, viewerId));
    const profiles = await this.loadProfilesWithTeams(otherIds);

    const incoming: FriendRequestItemResDto[] = [];
    const outgoing: FriendRequestItemResDto[] = [];

    for (const row of rows) {
      const otherId = this.counterpartyId(row, viewerId);
      const profile = profiles.get(otherId);
      if (!profile) continue;

      const item: FriendRequestItemResDto = {
        id: row.id,
        note: row.note ?? null,
        createdAt: row.createdAt,
        manager: profile.manager,
        team: profile.team,
      };

      if (row.requesterId === viewerId) {
        outgoing.push(item);
      } else {
        incoming.push(item);
      }
    }

    return { incoming, outgoing };
  }

  async getPendingCount(viewerId: Uuid): Promise<{ count: number }> {
    const count = await this.friendshipRepository
      .createQueryBuilder('f')
      .innerJoin(
        'user',
        'req',
        'req.id = f.requester_id AND req.deleted_at IS NULL',
      )
      .where('f.status = :status', { status: FriendshipStatus.PENDING })
      .andWhere('(f.user_low_id = :viewerId OR f.user_high_id = :viewerId)', {
        viewerId,
      })
      .andWhere('f.requester_id <> :viewerId', { viewerId })
      .getCount();

    return { count };
  }

  async getStatus(
    viewerId: Uuid,
    targetUserId: Uuid,
  ): Promise<FriendStatusResDto> {
    if (viewerId === targetUserId) {
      return { status: 'self' };
    }

    const target = await this.userRepository.findOne({
      where: { id: targetUserId },
      select: ['id'],
    });
    if (!target) {
      throw new NotFoundException(`Manager "${targetUserId}" not found`);
    }

    if (await this.botService.isBotUser(targetUserId)) {
      return { status: 'bot' };
    }

    if (await this.hasBlockBetween(viewerId, targetUserId)) {
      return { status: 'blocked' };
    }

    const [userLowId, userHighId] = canonicalFriendPair(viewerId, targetUserId);
    const existing = await this.friendshipRepository.findOne({
      where: { userLowId, userHighId },
    });

    if (!existing) {
      return { status: 'none' };
    }

    if (existing.status === FriendshipStatus.ACCEPTED) {
      return { status: 'friends' };
    }

    if (existing.requesterId === viewerId) {
      return { status: 'outgoing_pending', requestId: existing.id };
    }

    return { status: 'incoming_pending', requestId: existing.id };
  }

  async sendRequest(
    viewerId: Uuid,
    dto: SendFriendRequestDto,
  ): Promise<FriendStatusResDto> {
    const { targetUserId } = dto;
    if (viewerId === targetUserId) {
      throw new BadRequestException('Cannot send a friend request to yourself');
    }

    const target = await this.userRepository.findOne({
      where: { id: targetUserId },
      select: ['id'],
    });
    if (!target) {
      throw new NotFoundException(`Manager "${targetUserId}" not found`);
    }

    if (await this.botService.isBotUser(targetUserId)) {
      throw new BadRequestException('Cannot add a BOT manager as a friend');
    }

    if (await this.hasBlockBetween(viewerId, targetUserId)) {
      throw new ForbiddenException('Cannot send friend request due to block');
    }

    const trimmed = dto.note?.trim();
    const cleanNote = trimmed ? trimmed.slice(0, 80) : null;

    const [userLowId, userHighId] = canonicalFriendPair(viewerId, targetUserId);
    const existing = await this.friendshipRepository.findOne({
      where: { userLowId, userHighId },
    });

    if (existing) {
      if (existing.status === FriendshipStatus.ACCEPTED) {
        throw new ConflictException('Already friends');
      }
      if (existing.requesterId === viewerId) {
        throw new ConflictException('Friend request already sent');
      }

      // Mutual request: auto-accept the counterparty's pending request.
      existing.status = FriendshipStatus.ACCEPTED;
      existing.respondedAt = new Date();
      await this.friendshipRepository.save(existing);

      const accepterName = await this.getDisplayName(viewerId);
      await this.notificationRedis
        .create({
          userId: targetUserId,
          type: NotificationType.FRIEND_REQUEST_ACCEPTED,
          messageKey: 'notification.friendRequestAccepted',
          data: {
            accepterId: viewerId,
            accepterName,
            friendshipId: existing.id,
          },
        })
        .catch(() => null);

      return { status: 'friends' };
    }

    const row = new FriendshipEntity({
      userLowId,
      userHighId,
      requesterId: viewerId,
      status: FriendshipStatus.PENDING,
      note: cleanNote,
      respondedAt: null,
    });
    const saved = await this.friendshipRepository.save(row);

    const requesterName = await this.getDisplayName(viewerId);
    await this.notificationRedis
      .create({
        userId: targetUserId,
        type: NotificationType.FRIEND_REQUEST_RECEIVED,
        messageKey: 'notification.friendRequestReceived',
        data: {
          requestId: saved.id,
          requesterId: viewerId,
          requesterName,
          note: cleanNote,
        },
      })
      .catch(() => null);

    return { status: 'outgoing_pending', requestId: saved.id };
  }

  async acceptRequest(
    viewerId: Uuid,
    requestId: number,
  ): Promise<FriendStatusResDto> {
    const row = await this.friendshipRepository.findOne({
      where: { id: requestId },
    });
    if (!row || row.status !== FriendshipStatus.PENDING) {
      throw new NotFoundException('Friend request not found');
    }

    const isParticipant =
      row.userLowId === viewerId || row.userHighId === viewerId;
    if (!isParticipant || row.requesterId === viewerId) {
      throw new ForbiddenException('Not allowed to accept this friend request');
    }

    if (await this.hasBlockBetween(viewerId, row.requesterId)) {
      throw new ForbiddenException('Cannot accept request due to block');
    }

    row.status = FriendshipStatus.ACCEPTED;
    row.respondedAt = new Date();
    await this.friendshipRepository.save(row);

    const accepterName = await this.getDisplayName(viewerId);
    await this.notificationRedis
      .create({
        userId: row.requesterId,
        type: NotificationType.FRIEND_REQUEST_ACCEPTED,
        messageKey: 'notification.friendRequestAccepted',
        data: {
          accepterId: viewerId,
          accepterName,
          friendshipId: row.id,
        },
      })
      .catch(() => null);

    return { status: 'friends' };
  }

  async declineRequest(viewerId: Uuid, requestId: number): Promise<void> {
    const row = await this.friendshipRepository.findOne({
      where: { id: requestId },
    });
    if (!row || row.status !== FriendshipStatus.PENDING) {
      throw new NotFoundException('Friend request not found');
    }

    const isParticipant =
      row.userLowId === viewerId || row.userHighId === viewerId;
    if (!isParticipant || row.requesterId === viewerId) {
      throw new ForbiddenException('Not allowed to decline this friend request');
    }

    await this.friendshipRepository.delete({ id: row.id });
  }

  async cancelRequest(viewerId: Uuid, requestId: number): Promise<void> {
    const row = await this.friendshipRepository.findOne({
      where: { id: requestId },
    });
    if (!row || row.status !== FriendshipStatus.PENDING) {
      throw new NotFoundException('Friend request not found');
    }

    if (row.requesterId !== viewerId) {
      throw new ForbiddenException('Not allowed to cancel this friend request');
    }

    await this.friendshipRepository.delete({ id: row.id });
  }

  async removeFriend(viewerId: Uuid, friendUserId: Uuid): Promise<void> {
    if (viewerId === friendUserId) return;
    const [userLowId, userHighId] = canonicalFriendPair(viewerId, friendUserId);
    await this.friendshipRepository.delete({
      userLowId,
      userHighId,
      status: FriendshipStatus.ACCEPTED,
    });
  }
}

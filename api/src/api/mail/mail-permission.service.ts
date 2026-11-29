import { ErrorCode } from '@/constants/error-code.constant';
import { ValidationException } from '@/exceptions/validation.exception';
import {
  canonicalFriendPair,
  FriendshipEntity,
  MailBlockEntity,
  UserEntity,
  Uuid,
} from '@goalxi/database';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MailPermissionResponseDto, MailUserDto } from './dto/mail.res.dto';
import { MailBotService } from './mail-bot.service';

@Injectable()
export class MailPermissionService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(MailBlockEntity)
    private readonly blockRepository: Repository<MailBlockEntity>,
    @InjectRepository(FriendshipEntity)
    private readonly friendshipRepository: Repository<FriendshipEntity>,
    private readonly botService: MailBotService,
  ) {}

  async getPermission(
    viewerId: Uuid,
    recipientId: Uuid,
  ): Promise<MailPermissionResponseDto> {
    if (viewerId === recipientId) {
      return { canSend: false, reason: 'self' };
    }

    const recipient = await this.userRepository.findOne({
      where: { id: recipientId },
      select: ['id', 'deletedAt'],
      withDeleted: true,
    });

    if (!recipient || recipient.deletedAt) {
      return { canSend: false, reason: 'recipient_not_found' };
    }

    if (await this.botService.isBotUser(recipientId)) {
      return { canSend: false, reason: 'recipient_is_bot' };
    }

    if (await this.hasBlockBetween(viewerId, recipientId)) {
      return { canSend: false, reason: 'blocked' };
    }

    return { canSend: true, reason: null };
  }

  async assertCanSend(viewerId: Uuid, recipientId: Uuid): Promise<void> {
    const permission = await this.getPermission(viewerId, recipientId);

    if (permission.canSend) {
      return;
    }

    switch (permission.reason) {
      case 'self':
        throw new ValidationException(ErrorCode.M003);
      case 'recipient_not_found':
        throw new NotFoundException({ errorCode: ErrorCode.M004 });
      case 'recipient_is_bot':
        throw new ValidationException(ErrorCode.M011);
      case 'blocked':
        throw new ForbiddenException({ errorCode: ErrorCode.M005 });
      default:
        throw new ValidationException(ErrorCode.V000);
    }
  }

  async hasBlockBetween(userAId: Uuid, userBId: Uuid): Promise<boolean> {
    const block = await this.blockRepository.findOne({
      where: [
        { blockerId: userAId, blockedId: userBId },
        { blockerId: userBId, blockedId: userAId },
      ],
      select: ['blockerId', 'blockedId'],
    });

    return Boolean(block);
  }

  /**
   * Returns the users this viewer has blocked. Kept separate from
   * `getPermission`: the block list is private to the blocker.
   */
  async getBlockedUsers(viewerId: Uuid): Promise<MailUserDto[]> {
    const blocks = await this.blockRepository
      .createQueryBuilder('block')
      .leftJoinAndSelect('block.blocked', 'user')
      .where('block.blocker_id = :viewerId', { viewerId })
      .withDeleted()
      .orderBy('user.username', 'ASC')
      .getMany();

    return blocks
      .map((block) => block.blocked)
      .filter((user): user is UserEntity => Boolean(user))
      .map((user) => this.toUserDto(user));
  }

  async blockUser(viewerId: Uuid, targetId: Uuid): Promise<void> {
    if (viewerId === targetId) {
      throw new ValidationException(ErrorCode.M003);
    }

    const target = await this.userRepository.findOne({
      where: { id: targetId },
      select: ['id', 'deletedAt'],
      withDeleted: true,
    });

    if (!target || target.deletedAt) {
      throw new NotFoundException({ errorCode: ErrorCode.M004 });
    }

    await this.blockRepository
      .createQueryBuilder()
      .insert()
      .into(MailBlockEntity)
      .values({ blockerId: viewerId, blockedId: targetId })
      .orIgnore()
      .execute();

    const [userLowId, userHighId] = canonicalFriendPair(viewerId, targetId);
    await this.friendshipRepository.delete({ userLowId, userHighId });
  }

  async unblockUser(viewerId: Uuid, targetId: Uuid): Promise<void> {
    await this.blockRepository.delete({
      blockerId: viewerId,
      blockedId: targetId,
    });
  }

  toUserDto(user: UserEntity): MailUserDto {
    return {
      id: user.id,
      username: user.username,
      displayName: user.nickname || user.username,
      avatar: user.avatar ?? null,
      deleted: Boolean(user.deletedAt),
    };
  }
}

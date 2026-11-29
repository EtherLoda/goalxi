import { MailBotService } from '@/api/mail/mail-bot.service';
import {
  NotificationRedisService,
  NotificationType,
} from '@/api/notification/notification-redis.service';
import {
  canonicalFriendPair,
  FriendshipEntity,
  FriendshipStatus,
  MailBlockEntity,
  TeamEntity,
  UserEntity,
  Uuid,
} from '@goalxi/database';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { FriendService } from './friend.service';

const ALICE_ID = '11111111-1111-4111-8111-111111111111' as Uuid;
const BOB_ID = '22222222-2222-4222-8222-222222222222' as Uuid;
const REQ_ID = '33333333-3333-4333-8333-333333333333' as Uuid;

describe('FriendService', () => {
  let service: FriendService;

  const friendshipFindOne = jest.fn();
  const friendshipSave = jest.fn();
  const friendshipDelete = jest.fn();
  const userFindOne = jest.fn();
  const userFind = jest.fn();
  const teamFind = jest.fn();
  const blockFindOne = jest.fn();
  const isBotUser = jest.fn();
  const notificationCreate = jest.fn();

  beforeEach(async () => {
    friendshipFindOne.mockReset();
    friendshipSave.mockReset();
    friendshipDelete.mockReset();
    userFindOne.mockReset();
    userFind.mockReset();
    teamFind.mockReset();
    blockFindOne.mockReset();
    isBotUser.mockReset();
    notificationCreate.mockReset();

    userFindOne.mockImplementation(({ where }: { where: { id: Uuid } }) => {
      if (where.id === ALICE_ID) {
        return Promise.resolve({
          id: ALICE_ID,
          username: 'alice',
          nickname: 'Coach Alice',
        });
      }
      if (where.id === BOB_ID) {
        return Promise.resolve({
          id: BOB_ID,
          username: 'bob',
          nickname: 'Coach Bob',
        });
      }
      return Promise.resolve(null);
    });
    isBotUser.mockResolvedValue(false);
    blockFindOne.mockResolvedValue(null);
    notificationCreate.mockResolvedValue(undefined);
    friendshipSave.mockImplementation((entity: FriendshipEntity) =>
      Promise.resolve({
        ...entity,
        id: entity.id ?? REQ_ID,
        createdAt: new Date('2026-11-28T10:00:00Z'),
      }),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FriendService,
        {
          provide: getRepositoryToken(FriendshipEntity),
          useValue: {
            findOne: friendshipFindOne,
            save: friendshipSave,
            delete: friendshipDelete,
            createQueryBuilder: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(UserEntity),
          useValue: { findOne: userFindOne, find: userFind },
        },
        {
          provide: getRepositoryToken(TeamEntity),
          useValue: { find: teamFind },
        },
        {
          provide: getRepositoryToken(MailBlockEntity),
          useValue: { findOne: blockFindOne },
        },
        { provide: MailBotService, useValue: { isBotUser } },
        {
          provide: NotificationRedisService,
          useValue: { create: notificationCreate },
        },
      ],
    }).compile();

    service = module.get(FriendService);
  });

  describe('sendRequest', () => {
    it('creates a pending request with trimmed note and notifies recipient', async () => {
      friendshipFindOne.mockResolvedValue(null);

      const res = await service.sendRequest(ALICE_ID, {
        targetUserId: BOB_ID,
        note: '  Great match!  ',
      });

      expect(res).toEqual({ status: 'outgoing_pending', requestId: REQ_ID });
      const [low, high] = canonicalFriendPair(ALICE_ID, BOB_ID);
      expect(friendshipSave).toHaveBeenCalledWith(
        expect.objectContaining({
          userLowId: low,
          userHighId: high,
          requesterId: ALICE_ID,
          status: FriendshipStatus.PENDING,
          note: 'Great match!',
        }),
      );
      expect(notificationCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: BOB_ID,
          type: NotificationType.FRIEND_REQUEST_RECEIVED,
          messageKey: 'notification.friendRequestReceived',
          data: expect.objectContaining({
            requestId: REQ_ID,
            requesterId: ALICE_ID,
            requesterName: 'Coach Alice',
            note: 'Great match!',
          }),
        }),
      );
    });

    it('rejects adding self, missing users, BOT managers, and blocked users', async () => {
      await expect(
        service.sendRequest(ALICE_ID, { targetUserId: ALICE_ID }),
      ).rejects.toBeInstanceOf(BadRequestException);

      userFindOne.mockResolvedValueOnce(null);
      await expect(
        service.sendRequest(ALICE_ID, { targetUserId: BOB_ID }),
      ).rejects.toBeInstanceOf(NotFoundException);

      isBotUser.mockResolvedValueOnce(true);
      await expect(
        service.sendRequest(ALICE_ID, { targetUserId: BOB_ID }),
      ).rejects.toBeInstanceOf(BadRequestException);

      blockFindOne.mockResolvedValueOnce({
        blockerId: BOB_ID,
        blockedId: ALICE_ID,
      });
      await expect(
        service.sendRequest(ALICE_ID, { targetUserId: BOB_ID }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects duplicate pending requests and already-friends', async () => {
      friendshipFindOne.mockResolvedValueOnce({
        id: REQ_ID,
        requesterId: ALICE_ID,
        status: FriendshipStatus.PENDING,
      });
      await expect(
        service.sendRequest(ALICE_ID, { targetUserId: BOB_ID }),
      ).rejects.toBeInstanceOf(ConflictException);

      friendshipFindOne.mockResolvedValueOnce({
        id: REQ_ID,
        requesterId: BOB_ID,
        status: FriendshipStatus.ACCEPTED,
      });
      await expect(
        service.sendRequest(ALICE_ID, { targetUserId: BOB_ID }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('auto-accepts when counterparty already has a pending request', async () => {
      const [low, high] = canonicalFriendPair(ALICE_ID, BOB_ID);
      friendshipFindOne.mockResolvedValueOnce({
        id: REQ_ID,
        userLowId: low,
        userHighId: high,
        requesterId: BOB_ID,
        status: FriendshipStatus.PENDING,
      });

      const res = await service.sendRequest(ALICE_ID, {
        targetUserId: BOB_ID,
      });

      expect(res).toEqual({ status: 'friends' });
      expect(friendshipSave).toHaveBeenCalledWith(
        expect.objectContaining({
          id: REQ_ID,
          status: FriendshipStatus.ACCEPTED,
        }),
      );
      expect(notificationCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: BOB_ID,
          type: NotificationType.FRIEND_REQUEST_ACCEPTED,
          messageKey: 'notification.friendRequestAccepted',
          data: expect.objectContaining({
            accepterId: ALICE_ID,
            accepterName: 'Coach Alice',
          }),
        }),
      );
    });
  });

  describe('acceptRequest / declineRequest / cancelRequest / removeFriend', () => {
    it('allows only recipient to accept and notifies requester', async () => {
      const [low, high] = canonicalFriendPair(ALICE_ID, BOB_ID);
      friendshipFindOne.mockResolvedValueOnce({
        id: REQ_ID,
        userLowId: low,
        userHighId: high,
        requesterId: ALICE_ID,
        status: FriendshipStatus.PENDING,
      });

      const res = await service.acceptRequest(BOB_ID, REQ_ID);
      expect(res).toEqual({ status: 'friends' });
      expect(notificationCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: ALICE_ID,
          type: NotificationType.FRIEND_REQUEST_ACCEPTED,
        }),
      );
    });

    it('forbids requester from accepting or declining their own request', async () => {
      const [low, high] = canonicalFriendPair(ALICE_ID, BOB_ID);
      friendshipFindOne.mockResolvedValue({
        id: REQ_ID,
        userLowId: low,
        userHighId: high,
        requesterId: ALICE_ID,
        status: FriendshipStatus.PENDING,
      });

      await expect(
        service.acceptRequest(ALICE_ID, REQ_ID),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.declineRequest(ALICE_ID, REQ_ID),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('deletes row on decline by recipient and on cancel by requester', async () => {
      const [low, high] = canonicalFriendPair(ALICE_ID, BOB_ID);
      friendshipFindOne.mockResolvedValue({
        id: REQ_ID,
        userLowId: low,
        userHighId: high,
        requesterId: ALICE_ID,
        status: FriendshipStatus.PENDING,
      });

      await service.declineRequest(BOB_ID, REQ_ID);
      expect(friendshipDelete).toHaveBeenCalledWith({ id: REQ_ID });

      await expect(
        service.cancelRequest(BOB_ID, REQ_ID),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await service.cancelRequest(ALICE_ID, REQ_ID);
      expect(friendshipDelete).toHaveBeenCalledWith({ id: REQ_ID });
    });

    it('removes an accepted friendship by canonical pair', async () => {
      await service.removeFriend(ALICE_ID, BOB_ID);
      const [low, high] = canonicalFriendPair(ALICE_ID, BOB_ID);
      expect(friendshipDelete).toHaveBeenCalledWith({
        userLowId: low,
        userHighId: high,
        status: FriendshipStatus.ACCEPTED,
      });
    });
  });

  describe('getStatus', () => {
    it('returns self, bot, blocked, none, outgoing_pending, incoming_pending, and friends accurately', async () => {
      await expect(service.getStatus(ALICE_ID, ALICE_ID)).resolves.toEqual({
        status: 'self',
      });

      isBotUser.mockResolvedValueOnce(true);
      await expect(service.getStatus(ALICE_ID, BOB_ID)).resolves.toEqual({
        status: 'bot',
      });

      blockFindOne.mockResolvedValueOnce({
        blockerId: ALICE_ID,
        blockedId: BOB_ID,
      });
      await expect(service.getStatus(ALICE_ID, BOB_ID)).resolves.toEqual({
        status: 'blocked',
      });

      friendshipFindOne.mockResolvedValueOnce(null);
      await expect(service.getStatus(ALICE_ID, BOB_ID)).resolves.toEqual({
        status: 'none',
      });

      friendshipFindOne.mockResolvedValueOnce({
        id: REQ_ID,
        requesterId: ALICE_ID,
        status: FriendshipStatus.PENDING,
      });
      await expect(service.getStatus(ALICE_ID, BOB_ID)).resolves.toEqual({
        status: 'outgoing_pending',
        requestId: REQ_ID,
      });

      friendshipFindOne.mockResolvedValueOnce({
        id: REQ_ID,
        requesterId: BOB_ID,
        status: FriendshipStatus.PENDING,
      });
      await expect(service.getStatus(ALICE_ID, BOB_ID)).resolves.toEqual({
        status: 'incoming_pending',
        requestId: REQ_ID,
      });

      friendshipFindOne.mockResolvedValueOnce({
        id: REQ_ID,
        requesterId: BOB_ID,
        status: FriendshipStatus.ACCEPTED,
      });
      await expect(service.getStatus(ALICE_ID, BOB_ID)).resolves.toEqual({
        status: 'friends',
      });
    });
  });
});

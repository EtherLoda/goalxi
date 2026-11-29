import { ErrorCode } from '@/constants/error-code.constant';
import { ValidationException } from '@/exceptions/validation.exception';
import {
  canonicalFriendPair,
  FriendshipEntity,
  MailBlockEntity,
  UserEntity,
  Uuid,
} from '@goalxi/database';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { MailBotService } from './mail-bot.service';
import { MailPermissionService } from './mail-permission.service';

const VIEWER_ID = '8d81d579-48bd-4e2d-80dc-1df29680dbe5' as Uuid;
const RECIPIENT_ID = '8a138b41-fb6a-43e3-b394-b14f53b6ef18' as Uuid;

describe('MailPermissionService BOT recipient guard', () => {
  let service: MailPermissionService;
  const userFindOne = jest.fn();
  const blockFindOne = jest.fn();
  const blockInsertExecute = jest.fn();
  const friendshipDelete = jest.fn();
  const isBotUser = jest.fn();

  beforeEach(async () => {
    userFindOne.mockReset();
    userFindOne.mockResolvedValue({ id: RECIPIENT_ID, deletedAt: null });
    blockFindOne.mockReset();
    blockFindOne.mockResolvedValue(null);
    blockInsertExecute.mockReset();
    blockInsertExecute.mockResolvedValue(undefined);
    friendshipDelete.mockReset();
    friendshipDelete.mockResolvedValue(undefined);
    isBotUser.mockReset();
    isBotUser.mockResolvedValue(true);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MailPermissionService,
        {
          provide: getRepositoryToken(UserEntity),
          useValue: { findOne: userFindOne },
        },
        {
          provide: getRepositoryToken(MailBlockEntity),
          useValue: {
            findOne: blockFindOne,
            createQueryBuilder: () => ({
              insert: () => ({
                into: () => ({
                  values: () => ({
                    orIgnore: () => ({ execute: blockInsertExecute }),
                  }),
                }),
              }),
            }),
          },
        },
        {
          provide: getRepositoryToken(FriendshipEntity),
          useValue: { delete: friendshipDelete },
        },
        { provide: MailBotService, useValue: { isBotUser } },
      ],
    }).compile();

    service = module.get(MailPermissionService);
  });

  it('reports a BOT recipient as not sendable', async () => {
    await expect(
      service.getPermission(VIEWER_ID, RECIPIENT_ID),
    ).resolves.toEqual({ canSend: false, reason: 'recipient_is_bot' });
    expect(isBotUser).toHaveBeenCalledWith(RECIPIENT_ID);
    expect(blockFindOne).not.toHaveBeenCalled();
  });

  it('throws M011 when sending to a BOT recipient', async () => {
    await expect(
      service.assertCanSend(VIEWER_ID, RECIPIENT_ID),
    ).rejects.toBeInstanceOf(ValidationException);
  });

  it('keeps ordinary managers sendable', async () => {
    isBotUser.mockResolvedValue(false);

    await expect(
      service.getPermission(VIEWER_ID, RECIPIENT_ID),
    ).resolves.toEqual({ canSend: true, reason: null });
  });

  it('does not expose the BOT reason for missing recipients', async () => {
    userFindOne.mockResolvedValue(null);

    await expect(
      service.getPermission(VIEWER_ID, RECIPIENT_ID),
    ).resolves.toEqual({ canSend: false, reason: 'recipient_not_found' });
    expect(isBotUser).not.toHaveBeenCalled();
  });

  it('is reachable through the M011 error code', () => {
    expect(ErrorCode.M011).toBe('mail.error.recipient_is_bot');
  });

  it('removes any friendship or pending request when blocking a user', async () => {
    await service.blockUser(VIEWER_ID, RECIPIENT_ID);

    expect(blockInsertExecute).toHaveBeenCalledTimes(1);
    const [userLowId, userHighId] = canonicalFriendPair(
      VIEWER_ID,
      RECIPIENT_ID,
    );
    expect(friendshipDelete).toHaveBeenCalledWith({ userLowId, userHighId });
  });
});

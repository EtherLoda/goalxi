import { ErrorCode } from '@/constants/error-code.constant';
import { ValidationException } from '@/exceptions/validation.exception';
import { MailBlockEntity, UserEntity, Uuid } from '@goalxi/database';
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
  const isBotUser = jest.fn();

  beforeEach(async () => {
    userFindOne.mockReset();
    userFindOne.mockResolvedValue({ id: RECIPIENT_ID, deletedAt: null });
    blockFindOne.mockReset();
    blockFindOne.mockResolvedValue(null);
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
          useValue: { findOne: blockFindOne },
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
});

import { SessionEntity, UserEntity, verifyPassword } from '@goalxi/database';
import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChangePasswordReqDto } from './dto/change-password.req.dto';
import { UpdateMyProfileReqDto } from './dto/update-my-profile.req.dto';
import { UserService } from './user.service';

jest.mock('@goalxi/database', () => ({
  // Spread the real module so only the two password functions are
  // replaced — a bare object here would blank out every entity and
  // constant the file also imports.
  ...jest.requireActual('@goalxi/database'),
  // Pre-hash on the service side. After the `@BeforeUpdate` hook
  // was removed from `UserEntity.hashPassword` (it was re-hashing
  // the loaded hash on every PATCH /users/me and silently locking
  // users out), there's no longer a hook to do the hash for us on
  // the UPDATE path. Pre-hashing here means `save()` writes a
  // single argon2 blob — no double-hash, no plaintext leak.
  // Mirrors `AuthService.resetPassword`.
  hashPassword: jest.fn(async (s: string) => `hashed:${s}`),
  verifyPassword: jest.fn(async () => true),
}));

describe('UserService.changePassword', () => {
  let service: UserService;
  let userRepo: { findOneByOrFail: jest.Mock; save: jest.Mock };
  const { hashPassword } = jest.requireMock('@goalxi/database') as {
    hashPassword: jest.Mock;
  };

  const buildUser = (overrides: Partial<UserEntity> = {}) => {
    const u = new UserEntity();
    Object.assign(u, {
      id: 'u-1',
      password: 'hashed:oldpw',
      ...overrides,
    });
    return u;
  };

  beforeEach(async () => {
    userRepo = {
      findOneByOrFail: jest.fn(),
      save: jest.fn(async (u: UserEntity) => u),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: getRepositoryToken(UserEntity), useValue: userRepo },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
    jest.clearAllMocks();
  });

  it('throws UnauthorizedException when the current password is wrong', async () => {
    userRepo.findOneByOrFail.mockResolvedValueOnce(buildUser());
    (verifyPassword as jest.Mock).mockResolvedValueOnce(false);

    const dto = {
      currentPassword: 'wrong',
      newPassword: 'newpw123',
    } as ChangePasswordReqDto;

    await expect(
      service.changePassword('u-1' as any, 's-current' as any, dto),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(userRepo.save).not.toHaveBeenCalled();
  });

  it('pre-hashes the new password, persists it, and keeps the current session alive', async () => {
    const user = buildUser();
    userRepo.findOneByOrFail.mockResolvedValueOnce(user);
    (verifyPassword as jest.Mock).mockResolvedValueOnce(true);

    const deleteSpy = jest
      .spyOn(SessionEntity, 'delete')
      .mockResolvedValueOnce({ affected: 3 } as any);

    const dto = {
      currentPassword: 'oldpw',
      newPassword: 'newpw123',
    } as ChangePasswordReqDto;

    await service.changePassword('u-1' as any, 's-current' as any, dto);

    // 1. verified the current password
    expect(verifyPassword).toHaveBeenCalledWith('oldpw', 'hashed:oldpw');

    // 2. pre-hashed the plaintext on the service side, then
    //    saved. `UserEntity` no longer has a `@BeforeUpdate`
    //    hook to do the hashing for us, so this is the single
    //    source of "plaintext → argon2id" on the UPDATE path.
    //    (Register / create still go through `@BeforeInsert`.)
    expect(hashPassword).toHaveBeenCalledWith('newpw123');
    expect(user.password).toBe('hashed:newpw123');
    expect(userRepo.save).toHaveBeenCalledWith(user);

    // 3. deleted every other session, kept the current one
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    const criteria = deleteSpy.mock.calls[0][0] as any;
    expect(criteria.userId).toBe('u-1');
    // The `id: Not('s-current')` clause is the *whole point* of the
    // "keep current, kill the rest" policy — assert its presence.
    expect(JSON.stringify(criteria.id)).toContain('s-current');
  });

  it('persists and clears squadSort via updateMe', async () => {
    const user = buildUser({ squadSort: null });
    userRepo.findOneByOrFail.mockResolvedValueOnce(user);

    const saved = await service.updateMe('u-1' as any, {
      squadSort: 'shirtNumber:asc',
    });

    expect(user.squadSort).toBe('shirtNumber:asc');
    expect(saved.squadSort).toBe('shirtNumber:asc');

    userRepo.findOneByOrFail.mockResolvedValueOnce(user);
    const cleared = await service.updateMe('u-1' as any, {
      squadSort: null,
    });
    expect(user.squadSort).toBeNull();
    expect(cleared.squadSort).toBeNull();
  });

  it('writes empty string instead of null when clearing NOT NULL bio and avatar columns', async () => {
    const user = buildUser({
      nickname: 'OldName',
      bio: 'Old bio',
      avatar: 'https://example.com/a.webp',
    });
    userRepo.findOneByOrFail.mockResolvedValueOnce(user);

    const saved = await service.updateMe('u-1' as any, {
      nickname: 'NewName',
      bio: null,
      avatar: null,
    });

    expect(user.nickname).toBe('NewName');
    expect(user.bio).toBe('');
    expect(user.avatar).toBe('');
    expect(saved.bio).toBe('');
    expect(saved.avatar).toBe('');
  });

  it('accepts empty, whitespace, and null bio/avatar values in UpdateMyProfileReqDto', async () => {
    for (const payload of [
      { nickname: 'Manager01', bio: '' },
      { nickname: 'Manager01', bio: '   ' },
      { nickname: 'Manager01', bio: null },
      { avatar: '' },
      { avatar: null },
    ]) {
      const dto = plainToInstance(UpdateMyProfileReqDto, payload);
      const errors = await validate(dto);
      expect(errors).toEqual([]);
    }
  });
});

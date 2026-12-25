import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type Redis from 'ioredis';
import { ORGANISATION_CONFIG_KEY } from '../app/src/common/decorators/auth.decorators';
import { AuthenticatedUser } from '../app/src/common/interfaces/authenticated-user.interface';
import type { Database } from '../app/src/database/database.module';
import type { SignInService } from '../app/src/modules/auth/sign-in.service';
import { OrganisationLockGuard } from '../app/src/modules/organisation/organisation-lock.guard';
import { OrganisationLockService } from '../app/src/modules/organisation/organisation-lock.service';

const owner: AuthenticatedUser = {
  id: 'user-1',
  username: 'owner@example.com',
  email: 'owner@example.com',
  roles: ['tenant-owner'],
  tenantId: 'tenant-1',
  sessionId: 'session-1',
};

function buildService(passwordRequired: boolean | undefined) {
  const where = jest.fn().mockResolvedValue(passwordRequired === undefined ? [] : [{ passwordRequired }]);
  const db = { select: () => ({ from: () => ({ where }) }) } as unknown as Database;
  const redis = { expire: jest.fn(), set: jest.fn().mockResolvedValue('OK') };
  const signIn = { verifyPassword: jest.fn().mockResolvedValue(undefined) };
  const service = new OrganisationLockService(db, redis as unknown as Redis, signIn as unknown as SignInService);
  return { service, redis, signIn };
}

describe('Organisation password lock', () => {
  it('blocks an owner change until the password is confirmed', async () => {
    const { service, redis } = buildService(true);
    redis.expire.mockResolvedValue(0);
    await expect(service.assertUnlocked(owner)).rejects.toMatchObject({
      response: { error: 'ORGANISATION_LOCKED' },
    });
    expect(redis.expire).toHaveBeenCalledWith('organisation-unlock:tenant-1:user-1:session-1', 300);
  });

  it('lets the change through and renews the unlock while it is open', async () => {
    const { service, redis } = buildService(true);
    redis.expire.mockResolvedValue(1);
    await expect(service.assertUnlocked(owner)).resolves.toBeUndefined();
  });

  it('is on by default when the organisation has no stored choice', async () => {
    const { service, redis } = buildService(undefined);
    redis.expire.mockResolvedValue(0);
    await expect(service.assertUnlocked(owner)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not ask when the owner turned it off, or for other roles', async () => {
    const off = buildService(false);
    await expect(off.service.assertUnlocked(owner)).resolves.toBeUndefined();
    const approver = buildService(true);
    await expect(approver.service.assertUnlocked({ ...owner, roles: ['permit-approver'] })).resolves.toBeUndefined();
    expect(off.redis.expire).not.toHaveBeenCalled();
    expect(approver.redis.expire).not.toHaveBeenCalled();
  });

  it('unlocks this session for 5 minutes after Keycloak accepts the password', async () => {
    const { service, redis, signIn } = buildService(true);
    await expect(service.unlock(owner, 'secret')).resolves.toEqual({ passwordRequired: true, unlocked: true });
    expect(signIn.verifyPassword).toHaveBeenCalledWith('owner@example.com', 'secret');
    expect(redis.set).toHaveBeenCalledWith('organisation-unlock:tenant-1:user-1:session-1', '1', 'EX', 300);
  });

  it('reports a wrong password as forbidden, not as an ended session', async () => {
    const { service, redis, signIn } = buildService(true);
    signIn.verifyPassword.mockRejectedValue(new UnauthorizedException('Email or password is incorrect'));
    await expect(service.unlock(owner, 'wrong')).rejects.toThrow(new ForbiddenException('That password is incorrect'));
    expect(redis.set).not.toHaveBeenCalled();
  });
});

describe('Organisation lock guard', () => {
  const assertUnlocked = jest.fn().mockResolvedValue(undefined);
  const lockService = { assertUnlocked } as unknown as OrganisationLockService;

  const run = (marked: boolean, method: string) => {
    const reflector = {
      getAllAndOverride: (key: string) => (key === ORGANISATION_CONFIG_KEY ? marked : undefined),
    } as unknown as Reflector;
    const context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => ({ method, user: owner }) }),
    } as never;
    return new OrganisationLockGuard(reflector, lockService).canActivate(context);
  };

  beforeEach(() => assertUnlocked.mockClear());

  it('checks changes to Organisation configuration only', async () => {
    await expect(run(true, 'PATCH')).resolves.toBe(true);
    expect(assertUnlocked).toHaveBeenCalledWith(owner);
  });

  it('leaves reads and other routes open', async () => {
    await run(true, 'GET');
    await run(false, 'POST');
    expect(assertUnlocked).not.toHaveBeenCalled();
  });
});

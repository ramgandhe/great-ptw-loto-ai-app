import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { PasswordChangeRequiredException, SignInService } from '../app/src/modules/auth/sign-in.service';

/** Keycloak's token endpoint replies with `reply` to every call. */
function serviceReplying(reply: Record<string, unknown> | Record<string, unknown>[], keycloak: Record<string, unknown> = {}) {
  const replies = Array.isArray(reply) ? reply : [reply];
  let call = 0;
  global.fetch = jest.fn().mockImplementation(() => {
    const next = replies[Math.min(call, replies.length - 1)];
    call += 1;
    return Promise.resolve({ json: () => Promise.resolve(next) });
  }) as never;
  const db = { update: () => ({ set: () => ({ where: async () => undefined }) }) };
  return new SignInService({ get: () => undefined } as never, keycloak as never, db as never);
}

describe('SignInService', () => {
  it('returns a session for a correct password', async () => {
    const service = serviceReplying({ access_token: 'a', refresh_token: 'r', expires_in: 300 });
    await expect(service.signIn('Pat@Site.test', 'pw')).resolves.toEqual({ accessToken: 'a', refreshToken: 'r', expiresIn: 300 });
  });

  it('gives one message for a wrong password or unknown email', async () => {
    const service = serviceReplying({ error: 'invalid_grant', error_description: 'Invalid user credentials' });
    await expect(service.signIn('pat@site.test', 'bad')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('asks for a new password when the temporary one is still set', async () => {
    const service = serviceReplying(
      { error: 'invalid_grant', error_description: 'Account is not fully set up' },
      { findUserIdByEmail: jest.fn().mockResolvedValue('user-1'), releaseFinishedAccount: jest.fn().mockResolvedValue(false) },
    );
    await expect(service.signIn('pat@site.test', 'temp')).rejects.toBeInstanceOf(PasswordChangeRequiredException);
  });

  it('signs in when the password is already set and only a profile step is left', async () => {
    const releaseFinishedAccount = jest.fn().mockResolvedValue(true);
    const service = serviceReplying(
      [
        { error: 'invalid_grant', error_description: 'Account is not fully set up' },
        { access_token: 'a', refresh_token: 'r', expires_in: 300 },
      ],
      { findUserIdByEmail: jest.fn().mockResolvedValue('user-1'), releaseFinishedAccount },
    );
    await expect(service.signIn('pat@site.test', 'pw')).resolves.toEqual({ accessToken: 'a', refreshToken: 'r', expiresIn: 300 });
    expect(releaseFinishedAccount).toHaveBeenCalledWith('user-1');
  });

  it('says when the account is switched off', async () => {
    const service = serviceReplying({ error: 'invalid_grant', error_description: 'Account disabled' });
    await expect(service.signIn('pat@site.test', 'pw')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

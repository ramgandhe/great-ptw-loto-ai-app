import { BadRequestException } from '@nestjs/common';
import { PasswordResetService } from '../app/src/modules/auth/password-reset.service';

function build(options: { userId: string | null; claimed: unknown[]; mailSent?: boolean; lookup?: unknown[] }) {
  const inserts: unknown[] = [];
  const updates: unknown[] = [];
  const db = {
    insert: () => ({ values: (v: unknown) => (inserts.push(v), Promise.resolve()) }),
    update: () => ({
      set: (v: unknown) => (
        updates.push(v),
        {
          where: () => ({ returning: () => Promise.resolve(options.claimed) }),
        }
      ),
    }),
    select: () => ({
      from: () => ({
        where: async () => options.lookup ?? [],
      }),
    }),
  };
  const mail = { send: jest.fn().mockResolvedValue(options.mailSent ?? true) };
  const keycloak = {
    findUserIdByEmail: jest.fn().mockResolvedValue(options.userId),
    completePasswordChange: jest.fn(),
  };
  const service = new PasswordResetService(
    db as never,
    keycloak as never,
    mail as never,
    { get: (key: string) => (key === 'appPublicUrl' ? 'http://app.test' : undefined) } as never,
    { log: jest.fn() } as never,
  );
  return { service, inserts, updates, mail, keycloak };
}

describe('PasswordResetService', () => {
  it('sends nothing for an email without an account, and does not say so', async () => {
    const { service, inserts, mail } = build({ userId: null, claimed: [] });
    await expect(service.request('nobody@site.test')).resolves.toBeUndefined();
    expect(inserts).toHaveLength(0);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('stores only a hash and emails a link to the app', async () => {
    const { service, inserts, mail } = build({ userId: 'kc-1', claimed: [] });
    await service.request('Pat@Site.test');
    const row = inserts[0] as { tokenHash: string; email: string };
    const link = (mail.send.mock.calls[0][0] as { text: string }).text.match(/token=(\S+)/)![1];
    expect(row.email).toBe('pat@site.test');
    expect(row.tokenHash).toHaveLength(64);
    expect(row.tokenHash).not.toContain(link);
    const mailArg = mail.send.mock.calls[0][0] as { subject: string; text: string; html?: string };
    expect(mailArg.subject).toBe('Reset your PermitWiseAI password');
    expect(mailArg.html).toContain('Reset password');
    expect(mailArg.text).toContain('We received a request to reset your password for your PermitWiseAI account.');
    expect(mailArg.text).toContain('pat@site.test');
  });

  it('reports a used or expired link without using it', async () => {
    const used = build({
      userId: 'kc-1',
      claimed: [],
      lookup: [{ usedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }],
    });
    await expect(used.service.status('x'.repeat(43))).resolves.toEqual({ valid: false });

    const open = build({
      userId: 'kc-1',
      claimed: [],
      lookup: [{ usedAt: null, expiresAt: new Date(Date.now() + 60_000) }],
    });
    await expect(open.service.status('x'.repeat(43))).resolves.toEqual({ valid: true });

    const expired = build({
      userId: 'kc-1',
      claimed: [],
      lookup: [{ usedAt: null, expiresAt: new Date(Date.now() - 1) }],
    });
    await expect(expired.service.status('x'.repeat(43))).resolves.toEqual({ valid: false });

    const missing = build({ userId: 'kc-1', claimed: [], lookup: [] });
    await expect(missing.service.status('x'.repeat(43))).resolves.toEqual({ valid: false });
  });

  it('refuses an expired or already used link', async () => {
    const { service } = build({ userId: 'kc-1', claimed: [] });
    await expect(service.complete('x'.repeat(43), 'new password 1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('sends a 24-hour welcome invite and stores the invite token', async () => {
    const { service, inserts, mail } = build({ userId: 'kc-1', claimed: [], mailSent: true });
    const result = await service.sendSetPasswordLink({
      keycloakUserId: 'kc-1',
      email: 'Owner@Site.test',
      kind: 'welcome',
      inviteToken: 'invite-abc',
      name: 'Pat Owner',
      organisationName: 'Acme Plant',
    });
    expect(result).toEqual({ sent: true });
    const row = inserts[0] as { email: string; expiresAt: Date; inviteToken: string | null };
    expect(row.email).toBe('owner@site.test');
    expect(row.inviteToken).toBe('invite-abc');
    const hours = (row.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23);
    expect(hours).toBeLessThan(25);
    const mailArg = mail.send.mock.calls[0][0] as { subject: string; text: string; html?: string };
    expect(mailArg.subject).toBe('You are invited to PermitWiseAI - Get Started');
    expect(mailArg.text).toContain('reset-password?token=');
    expect(mailArg.text).not.toContain('/join?token=');
    expect(mailArg.text).toContain('You have been invited to join PermitWiseAI.');
    expect(mailArg.text).not.toContain('by PermitWiseAI');
    expect(mailArg.html).toContain('Accept Invitation &amp; Get Started');
    expect(mailArg.html).toContain('Acme Plant');
    expect(mailArg.html).not.toContain('by <strong>PermitWiseAI</strong>');
  });

  it('reports when the set-password email could not be sent', async () => {
    const { service } = build({ userId: 'kc-1', claimed: [], mailSent: false });
    const result = await service.sendSetPasswordLink({
      keycloakUserId: 'kc-1',
      email: 'a@b.test',
      kind: 'admin-reset',
    });
    expect(result).toEqual({ sent: false });
  });

  it('completes without signing in and returns the email', async () => {
    const claimed = [
      {
        id: 'tok-1',
        keycloakUserId: 'kc-1',
        email: 'pat@site.test',
        inviteToken: null,
      },
    ];
    const { service, keycloak } = build({ userId: 'kc-1', claimed });
    keycloak.completePasswordChange.mockResolvedValue(undefined);
    await expect(service.complete('x'.repeat(43), 'new password 1')).resolves.toEqual({
      email: 'pat@site.test',
    });
  });
});

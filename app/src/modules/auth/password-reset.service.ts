import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { passwordResetTokens, tenantUsers } from '../../database/schema';
import { KeycloakAdminService } from '../../infrastructure/keycloak/keycloak-admin.service';
import { MailService } from '../../infrastructure/mail/mail.service';
import { SignInService, type Session } from './sign-in.service';

const FORGOT_LINK_MINUTES = 30;
const ADMIN_LINK_HOURS = 24;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export type SetPasswordLinkKind = 'welcome' | 'admin-reset';

export type SendSetPasswordLinkParams = {
  keycloakUserId: string;
  email: string;
  kind: SetPasswordLinkKind;
  /** Organisation join URL for new tenant-owner invites. */
  joinUrl?: string;
  name?: string;
};

/**
 * "Forgot password" on the app's own pages, plus admin-issued set-password links for new
 * accounts. Nobody sees Keycloak, and no one waits on an administrator.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly keycloakAdmin: KeycloakAdminService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
    private readonly signIn: SignInService,
  ) {}

  /** Always resolves the same way, so the page cannot be used to find out who has an account. */
  async request(email: string): Promise<void> {
    const address = email.trim().toLowerCase();
    const userId = await this.keycloakAdmin.findUserIdByEmail(address).catch(() => null);
    if (!userId) {
      return;
    }
    const token = randomBytes(32).toString('base64url');
    await this.db.insert(passwordResetTokens).values({
      keycloakUserId: userId,
      email: address,
      tokenHash: hash(token),
      expiresAt: new Date(Date.now() + FORGOT_LINK_MINUTES * 60_000),
    });
    const link = this.resetLink(token);
    // Not awaited: sending takes time only when the account exists, which would give it away.
    void this.mail.send({
      to: address,
      subject: 'Reset your PermitWiseAI password',
      text: [
        'Someone asked to reset the password for this email on PermitWiseAI.',
        '',
        `Choose a new password here (the link works once, for ${FORGOT_LINK_MINUTES} minutes):`,
        link,
        '',
        'If it was not you, ignore this email. Your password stays as it is.',
      ].join('\n'),
    });
  }

  /**
   * Admin/system invite or password-reset email. Invalidates older unused links for this person.
   * Returns whether SMTP accepted the message (create still succeeds when false).
   */
  async sendSetPasswordLink(params: SendSetPasswordLinkParams): Promise<{ sent: boolean }> {
    const email = params.email.trim().toLowerCase();
    await this.db
      .update(passwordResetTokens)
      .set({ usedAt: new Date(), updatedAt: new Date() })
      .where(
        and(eq(passwordResetTokens.keycloakUserId, params.keycloakUserId), isNull(passwordResetTokens.usedAt)),
      );

    const token = randomBytes(32).toString('base64url');
    await this.db.insert(passwordResetTokens).values({
      keycloakUserId: params.keycloakUserId,
      email,
      tokenHash: hash(token),
      expiresAt: new Date(Date.now() + ADMIN_LINK_HOURS * 60 * 60_000),
    });

    const link = this.resetLink(token);
    const greeting = params.name?.trim() ? `Hello ${params.name.trim()},` : 'Hello,';
    const text =
      params.kind === 'welcome'
        ? [
            greeting,
            '',
            'An administrator created a PermitWiseAI account for this email.',
            '',
            `Choose a password here (the link works once, for ${ADMIN_LINK_HOURS} hours):`,
            link,
            ...(params.joinUrl
              ? [
                  '',
                  'After you set your password, open this link while signed in to join your organisation:',
                  params.joinUrl,
                ]
              : []),
            '',
            'If you were not expecting this, ignore this email.',
          ].join('\n')
        : [
            greeting,
            '',
            'An administrator asked you to choose a new PermitWiseAI password.',
            '',
            `Choose a new password here (the link works once, for ${ADMIN_LINK_HOURS} hours):`,
            link,
            '',
            'If you were not expecting this, ignore this email. Your current password stays as it is until you use the link.',
          ].join('\n');

    const sent = await this.mail.send({
      to: email,
      subject:
        params.kind === 'welcome'
          ? 'Set your PermitWiseAI password'
          : 'Choose a new PermitWiseAI password',
      text,
    });
    return { sent };
  }

  /** Uses the link once, sets the password, and signs the person in. */
  async complete(token: string, newPassword: string): Promise<Session> {
    // Claim the link before changing anything, so two tabs cannot use it twice.
    const [row] = await this.db
      .update(passwordResetTokens)
      .set({ usedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(passwordResetTokens.tokenHash, hash(token)),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!row) {
      throw new BadRequestException('This link has expired or was already used. Ask for a new one.');
    }
    try {
      await this.keycloakAdmin.completePasswordChange(row.keycloakUserId, newPassword);
    } catch (error) {
      // Password refused (for example by policy): give the link back so they can try another.
      await this.db.update(passwordResetTokens).set({ usedAt: null }).where(eq(passwordResetTokens.id, row.id));
      throw error;
    }
    // Older links for the same person stop working once the password has changed.
    await this.db
      .update(passwordResetTokens)
      .set({ usedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(passwordResetTokens.keycloakUserId, row.keycloakUserId), isNull(passwordResetTokens.usedAt)));
    await this.db
      .update(tenantUsers)
      .set({ temporaryPassword: null, updatedAt: new Date() })
      .where(eq(tenantUsers.keycloakUserId, row.keycloakUserId));
    return this.signIn.signIn(row.email, newPassword);
  }

  private resetLink(token: string): string {
    const base = (this.config.get<string>('appPublicUrl') ?? 'http://localhost:3000').replace(/\/$/, '');
    return `${base}/reset-password?token=${token}`;
  }
}

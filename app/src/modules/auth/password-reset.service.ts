import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { passwordResetTokens, tenantInvites, tenantUsers } from '../../database/schema';
import { KeycloakAdminService } from '../../infrastructure/keycloak/keycloak-admin.service';
import {
  AUTH_MAIL_SUBJECTS,
  buildAuthMailHtml,
  buildAuthMailText,
} from '../../infrastructure/mail/auth-mail.templates';
import { MailService } from '../../infrastructure/mail/mail.service';
import { AuditService } from '../logging/audit.service';

const FORGOT_LINK_MINUTES = 30;
const ADMIN_LINK_HOURS = 24;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export type SetPasswordLinkKind = 'welcome' | 'admin-reset';

export type SendSetPasswordLinkParams = {
  keycloakUserId: string;
  email: string;
  kind: SetPasswordLinkKind;
  /** Pending org-owner invite accepted when set-password succeeds. */
  inviteToken?: string;
  name?: string;
  organisationName?: string;
  invitedBy?: string;
};

export type CompletePasswordResetResult = {
  email: string;
};

/**
 * "Forgot password" on the app's own pages, plus admin-issued set-password links for new
 * accounts. Nobody sees Keycloak, and no one waits on an administrator.
 */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly keycloakAdmin: KeycloakAdminService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  /** Always resolves the same way, so the page cannot be used to find out who has an account. */
  async request(email: string): Promise<void> {
    const address = email.trim().toLowerCase();
    const userId = await this.keycloakAdmin.findUserIdByEmail(address).catch(() => null);
    if (!userId) {
      return;
    }
    const expiresAt = new Date(Date.now() + FORGOT_LINK_MINUTES * 60_000);
    const token = randomBytes(32).toString('base64url');
    await this.db.insert(passwordResetTokens).values({
      keycloakUserId: userId,
      email: address,
      tokenHash: hash(token),
      expiresAt,
    });
    const link = this.resetLink(token);
    const content = {
      variant: 'reset' as const,
      recipientEmail: address,
      actionUrl: link,
      expiryDate: this.formatDate(expiresAt),
      adminInitiated: false,
      logoUrl: this.logoUrl(),
    };
    // Not awaited: sending takes time only when the account exists, which would give it away.
    void this.mail.send({
      to: address,
      subject: AUTH_MAIL_SUBJECTS.reset,
      text: buildAuthMailText(content),
      html: buildAuthMailHtml(content),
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

    const expiresAt = new Date(Date.now() + ADMIN_LINK_HOURS * 60 * 60_000);
    const token = randomBytes(32).toString('base64url');
    await this.db.insert(passwordResetTokens).values({
      keycloakUserId: params.keycloakUserId,
      email,
      tokenHash: hash(token),
      expiresAt,
      inviteToken: params.inviteToken?.trim() || null,
    });

    const link = this.resetLink(token);
    const logoUrl = this.logoUrl();
    const name = params.name?.trim() || undefined;

    if (params.kind === 'welcome') {
      const content = {
        variant: 'invite' as const,
        recipientName: name,
        recipientEmail: email,
        organisationName: params.organisationName?.trim() || undefined,
        invitedBy: params.invitedBy?.trim() || undefined,
        actionUrl: link,
        invitationDate: this.formatDate(new Date()),
        expiryDate: this.formatDate(expiresAt),
        logoUrl,
      };
      const sent = await this.mail.send({
        to: email,
        subject: AUTH_MAIL_SUBJECTS.invite,
        text: buildAuthMailText(content),
        html: buildAuthMailHtml(content),
      });
      return { sent };
    }

    const content = {
      variant: 'reset' as const,
      recipientName: name,
      recipientEmail: email,
      actionUrl: link,
      expiryDate: this.formatDate(expiresAt),
      adminInitiated: true,
      logoUrl,
    };
    const sent = await this.mail.send({
      to: email,
      subject: AUTH_MAIL_SUBJECTS.reset,
      text: buildAuthMailText(content),
      html: buildAuthMailHtml(content),
    });
    return { sent };
  }

  /** True only while this exact link is unused and still inside its expiry. Does not use the link. */
  async status(token: string): Promise<{ valid: boolean }> {
    const [row] = await this.db
      .select({ usedAt: passwordResetTokens.usedAt, expiresAt: passwordResetTokens.expiresAt })
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, hash(token)));
    return { valid: Boolean(row && row.usedAt == null && row.expiresAt > new Date()) };
  }

  /**
   * Uses the link once and sets the password. Does not sign in — caller sends the person to login.
   * When the link carried an org-owner invite, that invite is accepted here.
   */
  async complete(token: string, newPassword: string): Promise<CompletePasswordResetResult> {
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

    if (row.inviteToken) {
      await this.acceptInviteOnSetPassword(row.inviteToken, row.keycloakUserId, row.email);
    }

    return { email: row.email };
  }

  private async acceptInviteOnSetPassword(
    inviteToken: string,
    keycloakUserId: string,
    email: string,
  ): Promise<void> {
    try {
      const [invite] = await this.db
        .select()
        .from(tenantInvites)
        .where(eq(tenantInvites.token, inviteToken));
      if (!invite || invite.status === 'cancelled') {
        return;
      }
      if (invite.status === 'accepted') {
        return;
      }
      const invitedEmail = invite.ownerEmail.toLowerCase();
      const matches =
        Boolean(invite.keycloakUserId && invite.keycloakUserId === keycloakUserId) ||
        invitedEmail === email.toLowerCase();
      if (!matches) {
        this.logger.warn(
          { inviteId: invite.id, email },
          'Set-password invite token did not match the account; invite left pending',
        );
        return;
      }
      await this.db
        .update(tenantInvites)
        .set({
          status: 'accepted',
          acceptedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(tenantInvites.id, invite.id));
      await this.auditService.log({
        action: 'tenant.invite.accepted',
        entityType: 'organisation',
        entityId: invite.organisationId,
        userId: keycloakUserId,
        tenantId: invite.tenantId,
        metadata: { via: 'set-password', email },
      });
    } catch (error) {
      this.logger.error(
        {
          err: error instanceof Error ? error.message : error,
          email,
        },
        'Failed to auto-accept organisation invite after set-password',
      );
    }
  }

  private resetLink(token: string): string {
    const base = (this.config.get<string>('appPublicUrl') ?? 'http://localhost:3000').replace(/\/$/, '');
    return `${base}/reset-password?token=${token}`;
  }

  private logoUrl(): string | undefined {
    const explicit = this.config.get<string>('mail.logoUrl')?.trim();
    if (explicit) {
      return explicit.replace(/\/$/, '');
    }
    const base = (this.config.get<string>('appPublicUrl') ?? 'http://localhost:3000').replace(/\/$/, '');
    return `${base}/assets/icon/app_icon.png`;
  }

  private formatDate(date: Date): string {
    return date.toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  }
}

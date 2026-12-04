const FOOTER_WEBSITE = 'https://permitwiseai.cloud';
const FOOTER_SUPPORT = 'support@permitwiseai.cloud';
const FOOTER_PRIVACY = 'https://permitwiseai.cloud/privacy-policy';

export type InviteMailContent = {
  variant: 'invite';
  recipientName?: string;
  recipientEmail: string;
  organisationName?: string;
  invitedBy?: string;
  actionUrl: string;
  invitationDate: string;
  expiryDate: string;
  logoUrl?: string;
};

export type ResetMailContent = {
  variant: 'reset';
  recipientName?: string;
  recipientEmail: string;
  actionUrl: string;
  expiryDate: string;
  /** Admin-issued reset vs self-service forgot-password. */
  adminInitiated?: boolean;
  logoUrl?: string;
};

export type AuthMailContent = InviteMailContent | ResetMailContent;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function logoBlock(logoUrl?: string): string {
  if (!logoUrl) {
    return `<p style="margin:0;font-size:20px;font-weight:bold;color:#0f172a;">PermitWiseAI</p>`;
  }
  return `<img src="${escapeHtml(logoUrl)}" alt="PermitWiseAI" width="150" style="display:block;max-width:150px;height:auto;border:0;">`;
}

function footerHtml(): string {
  return `
        <tr>
          <td align="center" style="background:#f8fafc;padding:25px 20px;">
            <p style="margin:0 0 12px;font-size:12px;">
              <a href="${FOOTER_WEBSITE}" style="color:#64748b;text-decoration:none;">Website</a>
              &nbsp; | &nbsp;
              <a href="mailto:${FOOTER_SUPPORT}" style="color:#64748b;text-decoration:none;">Support</a>
              &nbsp; | &nbsp;
              <a href="${FOOTER_PRIVACY}" style="color:#64748b;text-decoration:none;">Privacy</a>
            </p>
            <p style="margin:0;font-size:11px;color:#94a3b8;line-height:19px;">
              © ${new Date().getFullYear()} PermitWiseAI. All rights reserved.
            </p>
            <p style="margin:8px 0 0;font-size:11px;color:#94a3b8;">
              This is an automated email. Please do not reply.
            </p>
          </td>
        </tr>`;
}

function shell(opts: {
  title: string;
  bannerTitle: string;
  bannerSubtitle: string;
  bodyHtml: string;
  logoUrl?: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin:0; padding:0; background-color:#f4f6fa; font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f6fa;padding:35px 12px;">
  <tr>
    <td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" border="0"
             style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
        <tr>
          <td align="center" style="padding:28px 24px;background:#ffffff;">
            ${logoBlock(opts.logoUrl)}
          </td>
        </tr>
        <tr>
          <td align="center" style="background:#eff6ff;padding:35px 25px;">
            <h1 style="margin:0;color:#1e3a8a;font-size:27px;line-height:36px;">
              ${escapeHtml(opts.bannerTitle)}
            </h1>
            <p style="margin:12px 0 0;color:#475569;font-size:15px;line-height:24px;">
              ${escapeHtml(opts.bannerSubtitle)}
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:32px 30px;color:#334155;">
            ${opts.bodyHtml}
          </td>
        </tr>
        ${footerHtml()}
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

function ctaButton(url: string, label: string): string {
  const safeUrl = escapeHtml(url);
  return `
            <table cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 22px;">
              <tr>
                <td align="center" bgcolor="#2563eb" style="border-radius:6px;">
                  <a href="${safeUrl}"
                     style="display:inline-block;padding:15px 32px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:6px;">
                    ${escapeHtml(label)}
                  </a>
                </td>
              </tr>
            </table>`;
}

function fallbackLink(url: string): string {
  const safeUrl = escapeHtml(url);
  return `
            <div style="margin-top:28px;padding-top:20px;border-top:1px solid #e2e8f0;">
              <p style="font-size:13px;color:#475569;margin:0 0 10px;"><strong>Button not working?</strong></p>
              <p style="font-size:12px;color:#64748b;line-height:20px;margin:0 0 8px;">
                Copy and paste this link into your browser:
              </p>
              <a href="${safeUrl}" style="font-size:12px;color:#2563eb;word-break:break-all;">${safeUrl}</a>
            </div>`;
}

function securityNotice(email: string, kind: 'invite' | 'reset'): string {
  const line =
    kind === 'invite'
      ? `This invitation was sent to ${escapeHtml(email)}. If you weren't expecting this invitation, you can safely ignore this email. Never share your invitation link.`
      : `This message was sent to ${escapeHtml(email)}. If you did not ask to reset your password, you can safely ignore this email. Never share this link.`;
  return `
            <table width="100%" cellpadding="0" cellspacing="0"
                   style="background:#fff7ed;border-radius:6px;margin-top:28px;">
              <tr>
                <td style="padding:15px;">
                  <p style="margin:0 0 7px;font-size:13px;font-weight:bold;color:#9a3412;">Security Notice</p>
                  <p style="margin:0;font-size:12px;line-height:20px;color:#9a3412;">${line}</p>
                </td>
              </tr>
            </table>`;
}

export function buildAuthMailHtml(content: AuthMailContent): string {
  if (content.variant === 'invite') {
    const name = content.recipientName?.trim() || 'there';
    const invitedBy = content.invitedBy?.trim() || '';
    const byLine = invitedBy
      ? ` by <strong>${escapeHtml(invitedBy)}</strong>`
      : '';
    const orgName = content.organisationName?.trim();
    const invitedByRow = invitedBy
      ? `<p style="margin:12px 0 0;font-size:13px;color:#64748b;">
                    Invited by: <strong style="color:#334155;">${escapeHtml(invitedBy)}</strong>
                  </p>`
      : '';
    const orgCard = orgName
      ? `
            <table width="100%" cellpadding="0" cellspacing="0"
                   style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:22px 0;">
              <tr>
                <td style="padding:20px;">
                  <p style="margin:0 0 15px;color:#64748b;font-size:12px;font-weight:bold;letter-spacing:1px;">
                    YOUR ORGANIZATION
                  </p>
                  <p style="margin:0 0 8px;font-size:17px;color:#0f172a;font-weight:bold;">
                    ${escapeHtml(orgName)}
                  </p>
                  <p style="margin:0 0 15px;font-size:13px;color:#64748b;">
                    ${escapeHtml(content.recipientEmail)}
                  </p>
                  <hr style="border:0;border-top:1px solid #e2e8f0;">
                  ${invitedByRow}
                  <p style="margin:${invitedBy ? '8px' : '12px'} 0 0;font-size:13px;color:#64748b;">
                    Invitation date: <strong style="color:#334155;">${escapeHtml(content.invitationDate)}</strong>
                  </p>
                </td>
              </tr>
            </table>`
      : '';

    const bodyHtml = `
            <p style="font-size:15px;line-height:25px;margin:0 0 18px;">
              Hello <strong>${escapeHtml(name)}</strong>,
            </p>
            <p style="font-size:15px;line-height:25px;margin:0 0 20px;">
              Great news! You have been invited to join
              <strong>PermitWiseAI</strong>${byLine}.
              Your organization's workspace is ready.
            </p>
            ${orgCard}
            <h2 style="font-size:19px;color:#0f172a;margin:26px 0 12px;">Let's get you started</h2>
            <p style="font-size:15px;line-height:25px;margin:0 0 25px;color:#475569;">
              Accept your invitation by clicking the button below. You can then complete your account setup
              and access your dedicated workspace.
            </p>
            ${ctaButton(content.actionUrl, 'Accept Invitation & Get Started')}
            <p style="text-align:center;font-size:12px;color:#64748b;line-height:20px;margin:0 0 8px;">
              You'll choose a password, then sign in to open your workspace.
            </p>
            <p style="text-align:center;font-size:12px;color:#64748b;line-height:20px;">
              This invitation expires on <strong>${escapeHtml(content.expiryDate)}</strong>.
            </p>
            ${fallbackLink(content.actionUrl)}
            ${securityNotice(content.recipientEmail, 'invite')}
            <p style="font-size:14px;line-height:24px;margin:28px 0 5px;">
              We look forward to having you on board!
            </p>
            <p style="font-size:14px;line-height:23px;margin:0;">
              Best regards,<br>
              <strong>The PermitWiseAI Team</strong>
            </p>`;

    return shell({
      title: "You're Invited to PermitWiseAI",
      bannerTitle: "You're Invited!",
      bannerSubtitle: 'Welcome to PermitWiseAI',
      bodyHtml,
      logoUrl: content.logoUrl,
    });
  }

  const name = content.recipientName?.trim();
  const greeting = name ? `Hello <strong>${escapeHtml(name)}</strong>,` : 'Hello,';
  const email = escapeHtml(content.recipientEmail);
  const lead = content.adminInitiated
    ? 'An administrator asked to reset the password for your PermitWiseAI account.'
    : 'We received a request to reset your password for your PermitWiseAI account.';
  const actionHint = `Click <strong>Reset password</strong> below to set a new password for <strong>${email}</strong>.`;

  const bodyHtml = `
            <p style="font-size:15px;line-height:25px;margin:0 0 18px;">${greeting}</p>
            <p style="font-size:15px;line-height:25px;margin:0 0 12px;color:#475569;">${lead}</p>
            <p style="font-size:15px;line-height:25px;margin:0 0 25px;color:#475569;">${actionHint}</p>
            ${ctaButton(content.actionUrl, 'Reset password')}
            <p style="text-align:center;font-size:12px;color:#64748b;line-height:20px;">
              This link expires on <strong>${escapeHtml(content.expiryDate)}</strong>. After you set a new password, sign in to continue.
            </p>
            ${fallbackLink(content.actionUrl)}
            ${securityNotice(content.recipientEmail, 'reset')}
            <p style="font-size:14px;line-height:23px;margin:28px 0 0;">
              Best regards,<br>
              <strong>The PermitWiseAI Team</strong>
            </p>`;

  return shell({
    title: 'Reset your PermitWiseAI password',
    bannerTitle: 'Reset your password',
    bannerSubtitle: 'PermitWiseAI',
    bodyHtml,
    logoUrl: content.logoUrl,
  });
}

export function buildAuthMailText(content: AuthMailContent): string {
  if (content.variant === 'invite') {
    const name = content.recipientName?.trim() || 'there';
    const invitedBy = content.invitedBy?.trim() || '';
    const inviteLine = invitedBy
      ? `You have been invited to join PermitWiseAI by ${invitedBy}.`
      : 'You have been invited to join PermitWiseAI.';
    const lines = [
      `Hello ${name},`,
      '',
      inviteLine,
      content.organisationName ? `Organisation: ${content.organisationName}` : null,
      `Email: ${content.recipientEmail}`,
      '',
      'Accept your invitation and choose a password here:',
      content.actionUrl,
      '',
      "You'll choose a password, then sign in to open your workspace.",
      `This invitation expires on ${content.expiryDate}.`,
      '',
      'If you were not expecting this, ignore this email.',
      '',
      'The PermitWiseAI Team',
      FOOTER_WEBSITE,
    ];
    return lines.filter((line) => line !== null).join('\n');
  }

  const name = content.recipientName?.trim();
  const lead = content.adminInitiated
    ? 'An administrator asked to reset the password for your PermitWiseAI account.'
    : 'We received a request to reset your password for your PermitWiseAI account.';
  return [
    name ? `Hello ${name},` : 'Hello,',
    '',
    lead,
    `Click Reset password below to set a new password for ${content.recipientEmail}.`,
    '',
    content.actionUrl,
    '',
    `This link expires on ${content.expiryDate}. After you set a new password, sign in to continue.`,
    '',
    'If it was not you, ignore this email. Your password stays as it is.',
    '',
    'The PermitWiseAI Team',
    FOOTER_WEBSITE,
  ].join('\n');
}

export const AUTH_MAIL_SUBJECTS = {
  invite: 'You are invited to PermitWiseAI - Get Started',
  reset: 'Reset your PermitWiseAI password',
} as const;

import { AppError, type Logger } from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailService {
  sendRegistrationOtpEmail(params: {
    to: string;
    name: string;
    code: string;
    expiresMinutes: number;
  }): Promise<void>;
  sendPasswordResetOtpEmail(params: {
    to: string;
    name: string;
    code: string;
    expiresMinutes: number;
  }): Promise<void>;
  sendPasswordResetConfirmationEmail(params: { to: string; name: string }): Promise<void>;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderEmailLayout(params: {
  title: string;
  greeting: string;
  body: string;
  code?: string;
  footer: string;
}): string {
  const codeBlock = params.code
    ? `<div style="margin:24px 0;padding:18px 24px;border-radius:12px;background:#f4f3ff;border:1px solid #e0ddff;text-align:center;">
         <span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#4f46e5;">${escapeHtml(params.code)}</span>
       </div>`
    : '';

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <div style="max-width:520px;margin:32px auto;padding:32px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;">
      <div style="font-size:18px;font-weight:700;color:#4f46e5;margin-bottom:20px;">CollabDocs</div>
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#0f172a;">${escapeHtml(params.title)}</h1>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(params.greeting)}</p>
      <p style="margin:0;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(params.body)}</p>
      ${codeBlock}
      <p style="margin:20px 0 0;font-size:13px;line-height:1.5;color:#64748b;">${escapeHtml(params.footer)}</p>
    </div>
  </body>
</html>`;
}

export class ResendEmailService implements EmailService {
  private readonly apiKey: string | undefined;
  private readonly from: string;
  private readonly logger: Logger;
  private readonly fetchImpl: typeof fetch;

  constructor(
    config: Pick<ApiConfig, 'RESEND_API_KEY' | 'EMAIL_FROM'>,
    logger: Logger,
    fetchImpl: typeof fetch = fetch,
  ) {
    this.apiKey = config.RESEND_API_KEY?.trim() || undefined;
    this.from = config.EMAIL_FROM;
    this.logger = logger;
    this.fetchImpl = fetchImpl;
  }

  private async send(message: EmailMessage): Promise<void> {
    if (!this.apiKey) {
      this.logger.error({ to: message.to, subject: message.subject }, 'RESEND_API_KEY is not configured');
      throw new AppError(
        'Email delivery is not configured on the server. Please set RESEND_API_KEY.',
        { statusCode: 503, code: 'EMAIL_SERVICE_UNAVAILABLE' },
      );
    }

    const res = await this.fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => '');
      this.logger.error(
        { status: res.status, to: message.to, subject: message.subject, errorText },
        'Resend email delivery failed',
      );
      throw new AppError(
        'Could not send verification email. Please try again later.',
        { statusCode: 502, code: 'EMAIL_DELIVERY_FAILED' },
      );
    }
  }

  async sendRegistrationOtpEmail(params: {
    to: string;
    name: string;
    code: string;
    expiresMinutes: number;
  }): Promise<void> {
    const firstName = params.name.trim().split(/\s+/)[0] || 'there';
    const subject = `${params.code} is your CollabDocs verification code`;
    const body = `Use this 6-digit verification code to verify your email address and finish creating your CollabDocs account. It expires in ${params.expiresMinutes} minutes.`;
    const footer = "If you didn't request this account, you can safely ignore this email.";

    await this.send({
      to: params.to,
      subject,
      html: renderEmailLayout({
        title: 'Verify your email address',
        greeting: `Hi ${firstName},`,
        body,
        code: params.code,
        footer,
      }),
      text: `Hi ${firstName},\n\n${body}\n\nVerification code: ${params.code}\n\n${footer}`,
    });
  }

  async sendPasswordResetOtpEmail(params: {
    to: string;
    name: string;
    code: string;
    expiresMinutes: number;
  }): Promise<void> {
    const firstName = params.name.trim().split(/\s+/)[0] || 'there';
    const subject = `${params.code} is your CollabDocs password reset code`;
    const body = `Use this 6-digit code to verify your identity and choose a new password. It expires in ${params.expiresMinutes} minutes.`;
    const footer = "If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.";

    await this.send({
      to: params.to,
      subject,
      html: renderEmailLayout({
        title: 'Reset your password',
        greeting: `Hi ${firstName},`,
        body,
        code: params.code,
        footer,
      }),
      text: `Hi ${firstName},\n\n${body}\n\nReset code: ${params.code}\n\n${footer}`,
    });
  }

  async sendPasswordResetConfirmationEmail(params: { to: string; name: string }): Promise<void> {
    const firstName = params.name.trim().split(/\s+/)[0] || 'there';
    const subject = 'Your CollabDocs password was updated';
    const body =
      'Your CollabDocs account password has been changed successfully. If this was you, no further action is needed.';
    const footer =
      "If you didn't make this change, reset your password immediately and review your connected accounts.";

    await this.send({
      to: params.to,
      subject,
      html: renderEmailLayout({
        title: 'Password updated',
        greeting: `Hi ${firstName},`,
        body,
        footer,
      }),
      text: `Hi ${firstName},\n\n${body}\n\n${footer}`,
    });
  }
}

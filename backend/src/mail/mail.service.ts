import { Injectable } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';

type MailConfiguration = {
  transporter: Transporter;
  from: string;
  frontendBaseUrl: URL;
};

@Injectable()
export class MailService {
  private readonly configuration: MailConfiguration | null;

  constructor() {
    const host = process.env.SMTP_HOST?.trim();
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS;
    const from = process.env.SMTP_FROM?.trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const secureText = process.env.SMTP_SECURE?.trim().toLowerCase();
    const configured = [host, user, pass, from].some(Boolean);

    if (!configured) {
      this.configuration = null;
      return;
    }

    if (secureText && secureText !== 'true' && secureText !== 'false') {
      throw new Error("SMTP_SECURE must be set to 'true' or 'false'.");
    }

    const secure = secureText ? secureText === 'true' : port === 465;

    if (
      !host ||
      !user ||
      !pass ||
      !from ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    ) {
      throw new Error('SMTP configuration is incomplete or invalid.');
    }

    const frontendBaseUrlValue =
      process.env.FRONTEND_BASE_URL?.trim() || 'http://localhost:3000';
    const frontendBaseUrl = new URL(frontendBaseUrlValue);
    const schemeSeparator = frontendBaseUrlValue.indexOf('://');
    const authority =
      schemeSeparator < 0
        ? ''
        : frontendBaseUrlValue.slice(schemeSeparator + 3).split(/[/?#]/, 1)[0];

    if (
      schemeSeparator < 0 ||
      authority.includes('@') ||
      frontendBaseUrl.username ||
      frontendBaseUrl.password
    ) {
      throw new Error('FRONTEND_BASE_URL must not contain credentials.');
    }
    if (
      (frontendBaseUrl.pathname !== '' && frontendBaseUrl.pathname !== '/') ||
      frontendBaseUrlValue.includes('?') ||
      frontendBaseUrlValue.includes('#')
    ) {
      throw new Error(
        'FRONTEND_BASE_URL must be an origin without a path, query, or fragment.',
      );
    }
    if (
      !['http:', 'https:'].includes(frontendBaseUrl.protocol) ||
      (process.env.NODE_ENV === 'production' &&
        frontendBaseUrl.protocol !== 'https:')
    ) {
      throw new Error('FRONTEND_BASE_URL must use HTTPS in production.');
    }

    this.configuration = {
      transporter: nodemailer.createTransport({
        host,
        port,
        secure,
        requireTLS: !secure,
        auth: { user, pass },
        connectionTimeout: 10_000,
        greetingTimeout: 5_000,
        socketTimeout: 15_000,
      }),
      from,
      frontendBaseUrl,
    };
  }

  isConfigured(): boolean {
    return this.configuration !== null;
  }

  async verifyConnection(): Promise<void> {
    if (!this.configuration) {
      throw new Error('SMTP configuration is not available.');
    }

    await this.configuration.transporter.verify();
  }

  async sendPasswordResetEmail(to: string, name: string | null, token: string) {
    if (!this.configuration) return;

    const resetUrl = new URL(
      '/reset-password',
      this.configuration.frontendBaseUrl,
    );
    resetUrl.hash = new URLSearchParams({ token }).toString();
    const greeting = name?.trim() || 'there';
    const safeGreeting = greeting.replace(/[&<>"']/g, (character) => {
      const entities: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return entities[character];
    });
    const safeUrl = resetUrl
      .toString()
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;');

    await this.configuration.transporter.sendMail({
      from: this.configuration.from,
      to,
      subject: 'Reset your Atlas password',
      text: `Hello ${greeting},\n\nUse this link to reset your Atlas password. It expires in 30 minutes and can only be used once.\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
      html: `<p>Hello ${safeGreeting},</p><p>Use the link below to reset your Atlas password. It expires in 30 minutes and can only be used once.</p><p><a href="${safeUrl}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`,
    });
  }
}

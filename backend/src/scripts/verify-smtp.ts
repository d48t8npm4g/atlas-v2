import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { stderr, stdout } from 'node:process';
import { MailService } from '../mail/mail.service.js';

function loadEnvFileIfPresent(): void {
  const envPath = resolve(process.cwd(), '.env');
  if (existsSync(envPath)) process.loadEnvFile(envPath);
}

function getSmtpErrorDetails(error: unknown) {
  const record =
    typeof error === 'object' && error !== null
      ? (error as Record<string, unknown>)
      : null;
  const code =
    typeof record?.code === 'string' && /^[A-Z0-9_-]{1,40}$/i.test(record.code)
      ? record.code
      : 'unknown';
  const responseCode =
    typeof record?.responseCode === 'number' &&
    Number.isSafeInteger(record.responseCode) &&
    record.responseCode >= 100 &&
    record.responseCode <= 599
      ? record.responseCode
      : 'unknown';

  return `code=${code}, response=${responseCode}`;
}

async function main(): Promise<void> {
  loadEnvFileIfPresent();
  const mailService = new MailService();
  if (!mailService.isConfigured()) {
    throw new Error(
      'SMTP is not configured. Set SMTP_HOST, SMTP_USER, SMTP_PASS, and SMTP_FROM first.',
    );
  }

  try {
    await mailService.verifyConnection();
  } catch (error) {
    throw new Error(
      `SMTP connection verification failed (${getSmtpErrorDetails(error)}).`,
    );
  }

  stdout.write('SMTP connection verified. No email was sent.\n');
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : 'SMTP verification failed.';
  stderr.write(`${message}\n`);
  process.exitCode = 1;
});

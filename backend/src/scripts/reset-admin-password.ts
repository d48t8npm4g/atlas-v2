import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, UserRole } from '../generated/prisma/client.js';
import * as argon2 from 'argon2';

function loadEnvFileIfPresent(): void {
  const envPath = resolve(process.cwd(), '.env');
  if (existsSync(envPath)) process.loadEnvFile(envPath);
}

function askHidden(question: string): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    return Promise.reject(
      new Error('Run this command from an interactive terminal.'),
    );
  }

  return new Promise((resolvePrompt, rejectPrompt) => {
    let value = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    const onData = (chunk: Buffer) => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003') {
          cleanup();
          stdout.write('\n');
          rejectPrompt(new Error('Cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          stdout.write('\n');
          resolvePrompt(value);
          return;
        }
        if (character === '\u0008' || character === '\u007f') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            stdout.write('\b \b');
          }
          continue;
        }
        if (character >= ' ') {
          value += character;
          stdout.write('*');
        }
      }
    };

    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  loadEnvFileIfPresent();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to connect to PostgreSQL.');
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    const generateTemporaryPassword = process.argv.includes('--generate-temp');
    const emailArgumentIndex = process.argv.indexOf('--email');
    if (
      generateTemporaryPassword &&
      (emailArgumentIndex < 0 || !process.argv[emailArgumentIndex + 1])
    ) {
      throw new Error('Pass the admin email with --email.');
    }
    const email = generateTemporaryPassword
      ? process.argv[emailArgumentIndex + 1].trim().toLowerCase()
      : undefined;

    let targetEmail = email;
    if (!targetEmail) {
      const prompts = createInterface({ input: stdin, output: stdout });
      targetEmail = (await prompts.question('Admin email to recover: '))
        .trim()
        .toLowerCase();
      prompts.close();
    }

    const user = await prisma.user.findFirst({
      where: {
        email: { equals: targetEmail, mode: 'insensitive' },
        role: UserRole.ADMIN,
        isActive: true,
      },
      select: { id: true, email: true },
    });
    if (!user) {
      throw new Error('No active admin account matches that email.');
    }

    const password = generateTemporaryPassword
      ? randomBytes(24).toString('base64url')
      : await askHidden('New password (12-128 characters): ');
    const confirmation = generateTemporaryPassword
      ? password
      : await askHidden('Confirm new password: ');
    if (password.length < 12 || password.length > 128) {
      throw new Error('Password must be between 12 and 128 characters long.');
    }
    if (password !== confirmation) {
      throw new Error('Passwords do not match.');
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await argon2.hash(password),
          mustChangePassword: generateTemporaryPassword,
          authVersion: { increment: 1 },
        },
      }),
      prisma.auditLog.create({
        data: {
          actorId: null,
          action: 'ADMIN_PASSWORD_RECOVERY',
          entityType: 'USER',
          entityId: user.id,
          after: {
            method: generateTemporaryPassword
              ? 'GENERATED_TEMPORARY'
              : 'LOCAL_CLI',
          },
        },
      }),
    ]);

    if (generateTemporaryPassword) {
      stdout.write(
        `Temporary password (shown once; change it after signing in): ${password}\n`,
      );
    } else {
      stdout.write(
        `Admin password updated for ${user.email}. Sign in again.\n`,
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : 'Password reset failed.';
  console.error(`Admin password recovery failed: ${message}`);
  process.exitCode = 1;
});

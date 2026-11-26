import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, UserRole } from '../generated/prisma/client.js';
import * as argon2 from 'argon2';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';

function loadEnvFileIfPresent(): void {
  const envPath = resolve(process.cwd(), '.env');
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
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
    if ((await prisma.user.count()) > 0) {
      throw new Error(
        'Users already exist. Initial-admin setup only runs on an empty user table.',
      );
    }

    const readline = createInterface({ input: stdin, output: stdout });
    const email = (await readline.question('Admin email: '))
      .trim()
      .toLowerCase();
    const name = (await readline.question('Admin name (optional): ')).trim();
    readline.close();

    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Enter a valid email address.');
    }

    const password = await askHidden('Admin password (12-128 characters): ');
    const confirmation = await askHidden('Confirm password: ');

    if (password.length < 12 || password.length > 128) {
      throw new Error('Password must be between 12 and 128 characters long.');
    }

    if (password !== confirmation) {
      throw new Error('Passwords do not match.');
    }

    await prisma.user.create({
      data: {
        email,
        name: name || null,
        passwordHash: await argon2.hash(password),
        role: UserRole.ADMIN,
        factoryMemberships: {
          create: {
            factoryId: DEFAULT_FACTORY_ID,
            role: UserRole.ADMIN,
          },
        },
      },
    });

    stdout.write(`Initial admin created for ${email}.\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Setup failed.';
  console.error(`Admin setup failed: ${message}`);
  process.exitCode = 1;
});

import {
  BadRequestException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import { jest } from '@jest/globals';
import type { JwtService } from '@nestjs/jwt';
import { createHash, createHmac } from 'node:crypto';
import type { MailService } from '../mail/mail.service.js';
import { UserRole } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const verifyPassword =
  jest.fn<(hash: string, password: string) => Promise<boolean>>();
const hashPassword = jest.fn<(password: string) => Promise<string>>();
jest.unstable_mockModule('argon2', () => ({
  argon2id: 2,
  verify: verifyPassword,
  hash: hashPassword,
}));

const { AuthService } = await import('./auth.service.js');

describe('AuthService', () => {
  const prisma = {
    user: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      update: jest.fn<(args: unknown) => Promise<unknown>>(),
      updateMany: jest.fn<(args: unknown) => Promise<{ count: number }>>(),
    },
    loginAttemptBucket: {
      findMany: jest.fn<(args: unknown) => Promise<unknown>>(),
      deleteMany: jest.fn<(args: unknown) => Promise<{ count: number }>>(),
    },
    passwordResetToken: {
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      deleteMany: jest.fn<(args: unknown) => Promise<{ count: number }>>(),
    },
    auditLog: {
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    $transaction:
      jest.fn<
        (
          callback: (client: typeof transaction) => Promise<unknown>,
        ) => Promise<unknown>
      >(),
    $queryRaw: jest.fn<() => Promise<unknown>>(),
  };
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    passwordResetToken: {
      deleteMany: jest.fn<(args: unknown) => Promise<{ count: number }>>(),
      create:
        jest.fn<
          (args: {
            data: { userId: string; tokenHash: string; expiresAt: Date };
          }) => Promise<unknown>
        >(),
    },
    user: {
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      count: jest.fn<(args: unknown) => Promise<number>>(),
      update: jest.fn<(args: unknown) => Promise<unknown>>(),
      updateMany: jest.fn<(args: unknown) => Promise<{ count: number }>>(),
    },
    factoryMembership: {
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      count: jest.fn<(args: unknown) => Promise<number>>(),
      update: jest.fn<(args: unknown) => Promise<unknown>>(),
      updateMany: jest.fn<(args: unknown) => Promise<{ count: number }>>(),
    },
    auditLog: {
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
  };
  const jwtService = {
    signAsync: jest.fn<(payload: unknown) => Promise<string>>(),
  };
  const mailService = {
    isConfigured: jest.fn<() => boolean>(),
    sendPasswordResetEmail:
      jest.fn<
        (email: string, name: string | null, token: string) => Promise<void>
      >(),
  };

  let service: InstanceType<typeof AuthService>;
  const activeUser = {
    id: 'user-1',
    email: 'operator@example.com',
    passwordHash: 'stored-hash',
    name: 'Op',
    role: UserRole.OPERATOR,
    isActive: true,
    mustChangePassword: false,
    authVersion: 3,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const getSentResetToken = (): string => {
    const call = mailService.sendPasswordResetEmail.mock.calls[0];
    if (!call) throw new Error('Password reset email was not sent.');
    return call[2];
  };

  beforeEach(() => {
    jest.clearAllMocks();
    verifyPassword.mockReset();
    hashPassword.mockReset();
    prisma.loginAttemptBucket.findMany.mockResolvedValue([]);
    prisma.loginAttemptBucket.deleteMany.mockResolvedValue({ count: 0 });
    prisma.passwordResetToken.deleteMany.mockResolvedValue({ count: 0 });
    transaction.passwordResetToken.deleteMany.mockResolvedValue({ count: 0 });
    prisma.$queryRaw.mockResolvedValue([{ failures: 1 }]);
    transaction.$queryRaw.mockResolvedValue([{ id: activeUser.id }]);
    prisma.$transaction.mockImplementation((callback) => callback(transaction));
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
    );
  });

  it('sends a password reset only after storing a hashed token for a normalized active account', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: activeUser.id });
    transaction.user.findUnique.mockResolvedValue({
      id: activeUser.id,
      email: activeUser.email,
      name: activeUser.name,
    });
    transaction.passwordResetToken.create.mockResolvedValue({ id: 'reset-1' });
    mailService.isConfigured.mockReturnValue(true);
    let resolveDeliveryStarted!: () => void;
    const deliveryStarted = new Promise<void>((resolve) => {
      resolveDeliveryStarted = resolve;
    });
    mailService.sendPasswordResetEmail.mockImplementation(() => {
      resolveDeliveryStarted();
      return Promise.resolve();
    });
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      mailService as unknown as MailService,
    );

    await service.requestPasswordReset(
      '  OPERATOR@EXAMPLE.COM  ',
      '203.0.113.42',
    );
    await deliveryStarted;

    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: {
        email: { equals: 'operator@example.com', mode: 'insensitive' },
        isActive: true,
      },
      select: { id: true },
    });
    expect(transaction.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: activeUser.id },
    });
    const rawToken = getSentResetToken();
    expect(rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const createArgs = transaction.passwordResetToken.create.mock.calls[0]?.[0];
    expect(createArgs).toBeDefined();
    expect(createArgs?.data.userId).toBe(activeUser.id);
    expect(createArgs?.data.tokenHash).toBe(
      createHash('sha256').update(rawToken).digest('hex'),
    );
    expect(createArgs?.data.expiresAt).toBeInstanceOf(Date);
    expect(mailService.sendPasswordResetEmail).toHaveBeenCalledWith(
      activeUser.email,
      activeUser.name,
      rawToken,
    );
  });

  it('does not reveal missing accounts or send reset email when the account is unknown', async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    mailService.isConfigured.mockReturnValue(true);
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      mailService as unknown as MailService,
    );

    await service.requestPasswordReset('missing@example.com');
    await new Promise<void>((resolve) => setImmediate(resolve));

    expect(prisma.user.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('does not query accounts or record more attempts while a reset bucket is locked', async () => {
    prisma.loginAttemptBucket.findMany.mockResolvedValue([{ key: 'locked' }]);
    mailService.isConfigured.mockReturnValue(true);
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      mailService as unknown as MailService,
    );

    await expect(
      service.requestPasswordReset(activeUser.email, '203.0.113.42'),
    ).resolves.toBeUndefined();

    expect(prisma.loginAttemptBucket.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('does not send reset email once the email failure limit is reached', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ failures: 6 }]);
    mailService.isConfigured.mockReturnValue(true);
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      mailService as unknown as MailService,
    );

    await service.requestPasswordReset(activeUser.email);

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('removes the one-time token when password reset email delivery fails', async () => {
    prisma.user.findFirst.mockResolvedValue({ id: activeUser.id });
    transaction.user.findUnique.mockResolvedValue({
      id: activeUser.id,
      email: activeUser.email,
      name: activeUser.name,
    });
    transaction.passwordResetToken.create.mockResolvedValue({ id: 'reset-1' });
    mailService.isConfigured.mockReturnValue(true);
    let resolveCleanupStarted!: () => void;
    const cleanupStarted = new Promise<void>((resolve) => {
      resolveCleanupStarted = resolve;
    });
    prisma.passwordResetToken.deleteMany.mockImplementation(() => {
      resolveCleanupStarted();
      return Promise.resolve({ count: 1 });
    });
    mailService.sendPasswordResetEmail.mockRejectedValue(
      Object.assign(new Error('SMTP details must not be logged'), {
        code: 'ECONNECTION',
        responseCode: 550,
      }),
    );
    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      mailService as unknown as MailService,
    );
    const errorLog = jest.spyOn(
      (
        service as unknown as {
          logger: { error: (...args: unknown[]) => void };
        }
      ).logger,
      'error',
    );
    let resolveErrorLogged!: () => void;
    const errorLogged = new Promise<void>((resolve) => {
      resolveErrorLogged = resolve;
    });
    errorLog.mockImplementation(() => resolveErrorLogged());

    await service.requestPasswordReset(activeUser.email);
    await cleanupStarted;
    await errorLogged;

    const rawToken = getSentResetToken();
    expect(prisma.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: {
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
      },
    });
    expect(errorLog).toHaveBeenCalledWith(
      'Password reset email delivery failed (code=ECONNECTION, response=550).',
    );
    expect(errorLog).not.toHaveBeenCalledWith(
      expect.stringContaining('SMTP details must not be logged'),
    );
  });

  it('returns a token and public user on valid credentials', async () => {
    prisma.user.findFirst.mockResolvedValue(activeUser);
    verifyPassword.mockResolvedValue(true);
    prisma.user.update.mockResolvedValue(activeUser);
    jwtService.signAsync.mockResolvedValue('signed-jwt');

    const result = await service.login(
      {
        email: 'operator@example.com',
        password: 'correct-password',
      },
      '203.0.113.42',
    );

    expect(result.token).toBe('signed-jwt');
    expect(result.user).toEqual({
      id: 'user-1',
      email: 'operator@example.com',
      name: 'Op',
      role: UserRole.OPERATOR,
      isActive: true,
      mustChangePassword: false,
    });
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(jwtService.signAsync).toHaveBeenCalledWith({
      sub: 'user-1',
      role: UserRole.OPERATOR,
      ver: 3,
    });
    const hmac = (value: string) =>
      createHmac('sha256', process.env.JWT_SECRET ?? '')
        .update(value)
        .digest('hex');
    expect(prisma.loginAttemptBucket.deleteMany).toHaveBeenCalledWith({
      where: { key: hmac('email:operator@example.com') },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: activeUser.id,
        actorIdSnapshot: activeUser.id,
        actorEmailSnapshot: activeUser.email,
        actorNameSnapshot: activeUser.name,
        actorRoleSnapshot: UserRole.OPERATOR,
        action: 'AUTH_LOGIN_SUCCESS',
        entityType: 'auth-session',
        entityId: activeUser.id,
        after: { sourceKey: hmac('audit-ip:203.0.113.42') },
      },
    });
  });

  it('invalidates all existing sessions on logout', async () => {
    prisma.user.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.logout(activeUser.id)).resolves.toEqual({ ok: true });
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: activeUser.id, isActive: true },
      data: { authVersion: { increment: 1 } },
    });
  });

  it('keeps the final active administrator from being deactivated', async () => {
    transaction.user.findUnique.mockResolvedValue({
      id: 'admin-1',
      isActive: true,
      factoryMemberships: [{ factoryId: 'default-factory' }],
    });
    transaction.factoryMembership.findUnique.mockResolvedValue({
      role: UserRole.ADMIN,
      isActive: true,
    });
    transaction.factoryMembership.count.mockResolvedValue(1);

    await expect(
      service.updateUser('admin-1', 'admin-2', { isActive: false }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transaction.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'admin-1' },
      select: {
        id: true,
        isActive: true,
        factoryMemberships: {
          where: { isActive: true, role: UserRole.ADMIN },
          select: { factoryId: true },
        },
      },
    });
    expect(transaction.factoryMembership.findUnique).toHaveBeenCalledWith({
      where: {
        userId_factoryId: {
          userId: 'admin-1',
          factoryId: 'default-factory',
        },
      },
      select: { role: true, isActive: true },
    });
    expect(transaction.factoryMembership.count).toHaveBeenCalledWith({
      where: {
        factoryId: 'default-factory',
        role: UserRole.ADMIN,
        isActive: true,
        user: { isActive: true },
      },
    });
    expect(transaction.user.update).not.toHaveBeenCalled();
    expect(transaction.passwordResetToken.deleteMany).not.toHaveBeenCalled();
  });

  it('prevents admins from removing their own access or resetting their own password as an admin', async () => {
    await expect(
      service.updateUser('admin-1', 'admin-1', { role: UserRole.VIEWER }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.updateUser('admin-1', 'admin-1', { isActive: false }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.resetUserPassword('admin-1', 'admin-1', 'temporary-password'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(hashPassword).not.toHaveBeenCalled();
  });

  it('allows valid credentials when only the shared IP bucket is locked', async () => {
    const emailKey = createHmac('sha256', process.env.JWT_SECRET ?? '')
      .update('email:operator@example.com')
      .digest('hex');
    const ipKey = createHmac('sha256', process.env.JWT_SECRET ?? '')
      .update('ip:203.0.113.42')
      .digest('hex');
    prisma.loginAttemptBucket.findMany.mockImplementation((args) => {
      const query = args as { where: { key: { in: string[] } } };
      return Promise.resolve(
        query.where.key.in.includes(ipKey)
          ? [{ lockedUntil: new Date(Date.now() + 60_000) }]
          : [],
      );
    });
    prisma.user.findFirst.mockResolvedValue(activeUser);
    verifyPassword.mockResolvedValue(true);
    prisma.user.update.mockResolvedValue(activeUser);
    jwtService.signAsync.mockResolvedValue('signed-jwt');

    await expect(
      service.login(
        { email: 'operator@example.com', password: 'correct-password' },
        '203.0.113.42',
      ),
    ).resolves.toMatchObject({ token: 'signed-jwt' });

    expect(prisma.loginAttemptBucket.findMany).toHaveBeenCalledWith({
      where: {
        key: { in: [emailKey] },
        lockedUntil: { gt: expect.any(Date) as Date },
      },
      select: { lockedUntil: true },
    });
    expect(prisma.loginAttemptBucket.deleteMany).toHaveBeenCalledWith({
      where: { key: emailKey },
    });
  });

  it('keeps rejecting invalid credentials while the shared IP bucket is locked', async () => {
    const ipKey = createHmac('sha256', process.env.JWT_SECRET ?? '')
      .update('ip:203.0.113.42')
      .digest('hex');
    prisma.loginAttemptBucket.findMany.mockImplementation((args) => {
      const query = args as { where: { key: { in: string[] } } };
      return Promise.resolve(
        query.where.key.in.includes(ipKey)
          ? [{ lockedUntil: new Date(Date.now() + 60_000) }]
          : [],
      );
    });
    prisma.user.findFirst.mockResolvedValue(activeUser);
    verifyPassword.mockResolvedValue(false);
    prisma.$queryRaw
      .mockResolvedValueOnce([{ failures: 1 }])
      .mockResolvedValueOnce([{ failures: 21 }]);

    const error = await service
      .login(
        { email: 'operator@example.com', password: 'wrong-password' },
        '203.0.113.42',
      )
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect((error as HttpException).getResponse()).toMatchObject({
      rateLimitScope: 'ip',
    });
  });

  it('reports an account scope when the account is already locked', async () => {
    const emailKey = createHmac('sha256', process.env.JWT_SECRET ?? '')
      .update('email:operator@example.com')
      .digest('hex');
    prisma.loginAttemptBucket.findMany.mockImplementation((args) => {
      const query = args as { where: { key: { in: string[] } } };
      return Promise.resolve(
        query.where.key.in.includes(emailKey)
          ? [{ lockedUntil: new Date(Date.now() + 60_000) }]
          : [],
      );
    });

    const error = await service
      .login(
        { email: 'operator@example.com', password: 'wrong-password' },
        '203.0.113.42',
      )
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(429);
    expect((error as HttpException).getResponse()).toMatchObject({
      rateLimitScope: 'account',
    });
  });

  it('rejects a missing user with a generic 401 and verifies a dummy hash', async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    verifyPassword.mockResolvedValue(false);

    await expect(
      service.login({ email: 'missing@example.com', password: 'x' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(verifyPassword).toHaveBeenCalledTimes(1);
    expect(jwtService.signAsync).not.toHaveBeenCalled();
    const attemptedEmailKey = createHmac('sha256', process.env.JWT_SECRET ?? '')
      .update('audit-email:missing@example.com')
      .digest('hex');
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: null,
        actorIdSnapshot: null,
        actorEmailSnapshot: null,
        actorNameSnapshot: null,
        actorRoleSnapshot: null,
        action: 'AUTH_LOGIN_FAILURE',
        entityType: 'auth-session',
        entityId: `subject:${attemptedEmailKey}`,
        after: {},
      },
    });
  });

  it('rejects an inactive user with a generic 401 and verifies a dummy hash', async () => {
    prisma.user.findFirst.mockResolvedValue({
      ...activeUser,
      isActive: false,
    });
    verifyPassword.mockResolvedValue(false);

    await expect(
      service.login({
        email: 'operator@example.com',
        password: 'correct-password',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(verifyPassword).toHaveBeenCalledTimes(1);
    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it('rejects a wrong password with a generic 401', async () => {
    prisma.user.findFirst.mockResolvedValue(activeUser);
    verifyPassword.mockResolvedValue(false);

    await expect(
      service.login({
        email: 'operator@example.com',
        password: 'wrong-password',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(verifyPassword).toHaveBeenCalledWith(
      'stored-hash',
      'wrong-password',
    );
    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', null],
    [
      'expired',
      {
        id: 'reset-1',
        expiresAt: new Date(Date.now() - 1_000),
        user: { id: activeUser.id, isActive: true },
      },
    ],
    [
      'inactive',
      {
        id: 'reset-1',
        expiresAt: new Date(Date.now() + 60_000),
        user: { id: activeUser.id, isActive: false },
      },
    ],
  ])(
    'rejects a %s password reset token before hashing',
    async (_case, token) => {
      prisma.passwordResetToken.findUnique.mockResolvedValue(token);

      await expect(
        service.confirmPasswordReset('a'.repeat(43), 'new-password-123'),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(hashPassword).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('changes the password and audits a valid single-use reset token atomically', async () => {
    const token = 'a'.repeat(43);
    prisma.passwordResetToken.findUnique.mockResolvedValue({
      id: 'reset-1',
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: activeUser.id, isActive: true },
    });
    hashPassword.mockResolvedValue('new-password-hash');
    transaction.passwordResetToken.deleteMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 2 });
    transaction.user.update.mockResolvedValue({ id: activeUser.id });
    transaction.auditLog.create.mockResolvedValue({ id: 'audit-1' });

    await expect(
      service.confirmPasswordReset(token, 'new-password-123'),
    ).resolves.toEqual({ ok: true });

    expect(prisma.passwordResetToken.findUnique).toHaveBeenCalledWith({
      where: {
        tokenHash: createHash('sha256').update(token).digest('hex'),
      },
      include: { user: { select: { id: true, isActive: true } } },
    });
    expect(transaction.passwordResetToken.deleteMany).toHaveBeenNthCalledWith(
      1,
      {
        where: {
          id: 'reset-1',
          expiresAt: { gt: expect.any(Date) as Date },
        },
      },
    );
    expect(transaction.user.update).toHaveBeenCalledWith({
      where: { id: activeUser.id },
      data: {
        passwordHash: 'new-password-hash',
        mustChangePassword: false,
        authVersion: { increment: 1 },
      },
    });
    expect(transaction.passwordResetToken.deleteMany).toHaveBeenNthCalledWith(
      2,
      { where: { userId: activeUser.id } },
    );
    expect(transaction.auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: null,
        action: 'PASSWORD_RESET',
        entityType: 'USER',
        entityId: activeUser.id,
        after: { method: 'EMAIL' },
      },
    });
  });

  it('does not change a password when another request already claimed the token', async () => {
    prisma.passwordResetToken.findUnique.mockResolvedValue({
      id: 'reset-1',
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: activeUser.id, isActive: true },
    });
    hashPassword.mockResolvedValue('new-password-hash');
    transaction.passwordResetToken.deleteMany.mockResolvedValue({ count: 0 });

    await expect(
      service.confirmPasswordReset('a'.repeat(43), 'new-password-123'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transaction.user.update).not.toHaveBeenCalled();
    expect(transaction.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects an incorrect current password without hashing a new password', async () => {
    prisma.user.findUnique.mockResolvedValue({
      passwordHash: 'stored-hash',
      isActive: true,
    });
    verifyPassword.mockResolvedValue(false);

    await expect(
      service.changePassword('user-1', {
        currentPassword: 'wrong-password',
        newPassword: 'new-password-123',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(hashPassword).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', null],
    ['inactive', { passwordHash: 'stored-hash', isActive: false }],
  ])(
    'rejects a %s account before checking or hashing passwords',
    async (_case, user) => {
      prisma.user.findUnique.mockResolvedValue(user);

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'current-password',
          newPassword: 'new-password-123',
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(verifyPassword).not.toHaveBeenCalled();
      expect(hashPassword).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('requires a different password before starting a change transaction', async () => {
    prisma.user.findUnique.mockResolvedValue({
      passwordHash: 'stored-hash',
      isActive: true,
    });
    verifyPassword.mockResolvedValue(true);

    await expect(
      service.changePassword('user-1', {
        currentPassword: 'same-password',
        newPassword: 'same-password',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(hashPassword).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('changes password atomically, revokes sessions, and removes outstanding reset tokens', async () => {
    prisma.user.findUnique.mockResolvedValue({
      passwordHash: 'stored-hash',
      isActive: true,
    });
    verifyPassword.mockResolvedValue(true);
    hashPassword.mockResolvedValue('new-password-hash');
    transaction.user.updateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.changePassword('user-1', {
        currentPassword: 'current-password',
        newPassword: 'new-password-123',
      }),
    ).resolves.toEqual({ ok: true });

    expect(transaction.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'user-1',
        isActive: true,
        passwordHash: 'stored-hash',
      },
      data: {
        passwordHash: 'new-password-hash',
        mustChangePassword: false,
        authVersion: { increment: 1 },
      },
    });
    expect(transaction.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
  });

  it('does not overwrite or revoke tokens when the password changes concurrently', async () => {
    prisma.user.findUnique.mockResolvedValue({
      passwordHash: 'stored-hash',
      isActive: true,
    });
    verifyPassword.mockResolvedValue(true);
    hashPassword.mockResolvedValue('new-password-hash');
    transaction.user.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.changePassword('user-1', {
        currentPassword: 'current-password',
        newPassword: 'new-password-123',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(transaction.passwordResetToken.deleteMany).not.toHaveBeenCalled();
  });
});

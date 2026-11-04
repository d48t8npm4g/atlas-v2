import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { Prisma, UserRole } from '../generated/prisma/client.js';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUserResponse } from './auth.types.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import { MailService } from '../mail/mail.service.js';

const INVALID_CREDENTIALS = 'Invalid credentials';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const EMAIL_FAILURE_LIMIT = 5;
const IP_FAILURE_LIMIT = 20;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const SAFE_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

function parseAuditDate(value: string | undefined, endExclusive = false) {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException('Audit dates must use YYYY-MM-DD format.');
  }

  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new BadRequestException('Invalid audit date.');
  }
  if (endExclusive) parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    @Optional() private readonly mailService?: MailService,
  ) {}

  async requestPasswordReset(email: string, clientIp?: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const emailBucketKey = this.getLoginBucketKey(
      `password-reset:email:${normalizedEmail}`,
    );
    const ipBucketKey = clientIp
      ? this.getLoginBucketKey(`password-reset:ip:${clientIp}`)
      : undefined;
    const bucketKeys = [emailBucketKey, ...(ipBucketKey ? [ipBucketKey] : [])];
    const now = new Date();
    const lockedBuckets = await this.prisma.loginAttemptBucket.findMany({
      where: { key: { in: bucketKeys }, lockedUntil: { gt: now } },
      select: { key: true },
    });

    if (lockedBuckets.length > 0) return;

    await this.recordLoginFailure(emailBucketKey, EMAIL_FAILURE_LIMIT, now);
    if (ipBucketKey) {
      await this.recordLoginFailure(ipBucketKey, IP_FAILURE_LIMIT, now);
    }

    if (this.mailService?.isConfigured()) {
      void this.deliverPasswordReset(normalizedEmail).catch(() => {
        this.logger.error('Password reset request could not be processed.');
      });
    }
  }

  async confirmPasswordReset(
    token: string,
    password: string,
  ): Promise<{ ok: true }> {
    const now = new Date();
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const resetToken = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, isActive: true } } },
    });

    if (
      !resetToken ||
      !resetToken.user.isActive ||
      resetToken.expiresAt <= now
    ) {
      throw new BadRequestException(
        'This password reset link is invalid or expired.',
      );
    }

    const passwordHash = await argon2.hash(password);
    await this.prisma.$transaction(async (transaction) => {
      const claimed = await transaction.passwordResetToken.deleteMany({
        where: { id: resetToken.id, expiresAt: { gt: now } },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException(
          'This password reset link is invalid or expired.',
        );
      }

      await transaction.user.update({
        where: { id: resetToken.user.id },
        data: {
          passwordHash,
          mustChangePassword: false,
          authVersion: { increment: 1 },
        },
      });
      await transaction.passwordResetToken.deleteMany({
        where: { userId: resetToken.user.id },
      });
      await transaction.auditLog.create({
        data: {
          actorId: null,
          action: 'PASSWORD_RESET',
          entityType: 'USER',
          entityId: resetToken.user.id,
          after: { method: 'EMAIL' },
        },
      });
    });

    return { ok: true };
  }

  private async deliverPasswordReset(email: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' }, isActive: true },
      select: { id: true, email: true, name: true },
    });
    if (!user) return;

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

    await this.prisma.$transaction([
      this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id } }),
      this.prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash, expiresAt },
      }),
    ]);

    try {
      await this.mailService?.sendPasswordResetEmail(
        user.email,
        user.name,
        rawToken,
      );
    } catch {
      await this.prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
      this.logger.error('Password reset email delivery failed.');
    }
  }

  findUsers() {
    return this.prisma.user.findMany({
      select: SAFE_USER_SELECT,
      orderBy: [{ createdAt: 'asc' }, { email: 'asc' }],
    });
  }

  async findAuditLogs(
    page = 1,
    limit = 25,
    searchText?: string,
    fromDateText?: string,
    toDateText?: string,
  ) {
    const currentPage = Math.max(Math.trunc(page) || 1, 1);
    const pageSize = Math.min(Math.max(Math.trunc(limit) || 25, 1), 100);
    const search = searchText?.trim().slice(0, 100);
    const fromDate = parseAuditDate(fromDateText);
    const toDateExclusive = parseAuditDate(toDateText, true);
    if (fromDate && toDateExclusive && fromDate >= toDateExclusive) {
      throw new BadRequestException('Start date must be on or before end date.');
    }
    const where: Prisma.AuditLogWhereInput = {
      ...(fromDate || toDateExclusive
        ? {
            createdAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDateExclusive ? { lt: toDateExclusive } : {}),
            },
          }
        : {}),
      ...(search
        ? {
          OR: [
            { action: { contains: search, mode: 'insensitive' } },
            { entityType: { contains: search, mode: 'insensitive' } },
            { entityId: { contains: search, mode: 'insensitive' } },
            {
              actor: {
                is: {
                  OR: [
                    { email: { contains: search, mode: 'insensitive' } },
                    { name: { contains: search, mode: 'insensitive' } },
                  ],
                },
              },
            },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip: (currentPage - 1) * pageSize,
        take: pageSize,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          actor: {
            select: { id: true, email: true, name: true, role: true },
          },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    const totalPages = Math.ceil(total / pageSize);
    return {
      data,
      meta: {
        page: currentPage,
        limit: pageSize,
        total,
        totalPages,
        hasNextPage: currentPage < totalPages,
        hasPreviousPage: currentPage > 1,
      },
    };
  }

  async createUser(dto: CreateUserDto) {
    const email = dto.email.trim().toLowerCase();
    const existingUser = await this.prisma.user.findFirst({
      where: {
        email: {
          equals: email,
          mode: 'insensitive',
        },
      },
      select: { id: true },
    });

    if (existingUser) {
      throw new ConflictException('A user with this email already exists.');
    }

    try {
      return await this.prisma.user.create({
        data: {
          email,
          name: dto.name?.trim() || null,
          passwordHash: await argon2.hash(dto.password),
          role: dto.role ?? UserRole.OPERATOR,
        },
        select: SAFE_USER_SELECT,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('A user with this email already exists.');
      }

      throw error;
    }
  }

  async updateUser(userId: string, actorId: string, dto: UpdateUserDto) {
    if (dto.role === undefined && dto.isActive === undefined) {
      throw new BadRequestException(
        'Provide a role or active status to update.',
      );
    }

    if (
      userId === actorId &&
      (dto.isActive === false ||
        (dto.role !== undefined && dto.role !== UserRole.ADMIN))
    ) {
      throw new BadRequestException('You cannot remove your own admin access.');
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
        // Serialize role/status changes so two admins cannot concurrently remove
        // the final active administrator.
        await transaction.$queryRaw`SELECT pg_advisory_xact_lock(27491, 1)`;

        const target = await transaction.user.findUnique({
          where: { id: userId },
          select: { role: true, isActive: true },
        });
        if (!target) {
          throw new NotFoundException('User not found.');
        }

        const removingAdminAccess =
          target.role === UserRole.ADMIN &&
          target.isActive &&
          (dto.isActive === false ||
            (dto.role !== undefined && dto.role !== UserRole.ADMIN));
        if (removingAdminAccess) {
          const activeAdminCount = await transaction.user.count({
            where: { role: UserRole.ADMIN, isActive: true },
          });
          if (activeAdminCount <= 1) {
            throw new BadRequestException(
              'At least one active administrator must remain.',
            );
          }
        }

        return transaction.user.update({
          where: { id: userId },
          data: {
            role: dto.role,
            isActive: dto.isActive,
            ...(dto.isActive === false ? { authVersion: { increment: 1 } } : {}),
          },
          select: SAFE_USER_SELECT,
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('User not found.');
      }

      throw error;
    }
  }

  async login(
    dto: LoginDto,
    clientIp?: string,
  ): Promise<{ token: string; user: AuthUserResponse }> {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const emailBucketKey = this.getLoginBucketKey(`email:${normalizedEmail}`);
    const ipBucketKey = clientIp
      ? this.getLoginBucketKey(`ip:${clientIp}`)
      : undefined;
    const bucketKeys = [emailBucketKey, ...(ipBucketKey ? [ipBucketKey] : [])];
    const now = new Date();

    const lockedBuckets = await this.prisma.loginAttemptBucket.findMany({
      where: {
        key: { in: bucketKeys },
        lockedUntil: { gt: now },
      },
      select: { lockedUntil: true },
    });

    if (lockedBuckets.length > 0) {
      const lockExpiresAt = Math.max(
        ...lockedBuckets.map((bucket) => bucket.lockedUntil?.getTime() ?? now.getTime()),
      );
      throw new HttpException(
        {
          message: 'Too many login attempts. Try again later.',
          retryAfterSeconds: Math.max(1, Math.ceil((lockExpiresAt - now.getTime()) / 1000)),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.prisma.user.findFirst({
      where: {
        email: {
          equals: normalizedEmail,
          mode: 'insensitive',
        },
      },
    });

    let passwordValid = false;
    if (user?.isActive) {
      try {
        passwordValid = await argon2.verify(user.passwordHash, dto.password);
      } catch {
        passwordValid = false;
      }
    }

    if (!user || !user.isActive || !passwordValid) {
      await this.recordLoginFailure(emailBucketKey, EMAIL_FAILURE_LIMIT, now);
      if (ipBucketKey) {
        await this.recordLoginFailure(ipBucketKey, IP_FAILURE_LIMIT, now);
      }
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    await this.prisma.loginAttemptBucket.deleteMany({
      where: { key: emailBucketKey },
    });

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const token = await this.jwtService.signAsync({
      sub: user.id,
      role: user.role,
      ver: user.authVersion,
    });

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isActive: user.isActive,
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });

    if (
      !user ||
      !(await argon2.verify(user.passwordHash, dto.currentPassword))
    ) {
      throw new UnauthorizedException('Current password is incorrect.');
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException(
        'Choose a new password different from the current password.',
      );
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await argon2.hash(dto.newPassword),
        mustChangePassword: false,
        authVersion: { increment: 1 },
      },
    });

    return { ok: true };
  }

  async resetUserPassword(userId: string, actorId: string, password: string) {
    if (userId === actorId) {
      throw new BadRequestException(
        'Use your account password settings to change your own password.',
      );
    }

    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data: {
          passwordHash: await argon2.hash(password),
          mustChangePassword: true,
          authVersion: { increment: 1 },
        },
        select: SAFE_USER_SELECT,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('User not found.');
      }

      throw error;
    }
  }

  private getLoginBucketKey(value: string): string {
    return createHmac('sha256', process.env.JWT_SECRET ?? '')
      .update(value)
      .digest('hex');
  }

  private async recordLoginFailure(
    key: string,
    limit: number,
    now: Date,
  ): Promise<void> {
    const windowCutoff = new Date(now.getTime() - LOGIN_WINDOW_MS);
    const lockUntil = new Date(now.getTime() + LOGIN_LOCK_MS);

    await this.prisma.$executeRaw`
      INSERT INTO "LoginAttemptBucket" ("key", "failures", "windowStartedAt", "lockedUntil", "createdAt", "updatedAt")
      VALUES (${key}, 1, ${now}, NULL, ${now}, ${now})
      ON CONFLICT ("key") DO UPDATE SET
        "failures" = CASE
          WHEN "LoginAttemptBucket"."windowStartedAt" <= ${windowCutoff} THEN 1
          ELSE "LoginAttemptBucket"."failures" + 1
        END,
        "windowStartedAt" = CASE
          WHEN "LoginAttemptBucket"."windowStartedAt" <= ${windowCutoff} THEN ${now}
          ELSE "LoginAttemptBucket"."windowStartedAt"
        END,
        "lockedUntil" = CASE
          WHEN "LoginAttemptBucket"."windowStartedAt" <= ${windowCutoff} THEN NULL
          WHEN "LoginAttemptBucket"."failures" + 1 >= ${limit} THEN ${lockUntil}
          ELSE "LoginAttemptBucket"."lockedUntil"
        END,
        "updatedAt" = ${now}
    `;
  }
}

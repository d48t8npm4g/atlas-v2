import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { Prisma, UserRole } from '../generated/prisma/client.js';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  normalizePagination,
  resolveCurrentPage,
} from '../shared/pagination.js';
import {
  normalizeOptionalText,
  normalizeSearchTerm,
} from '../shared/search.js';
import { parseUtcDateOnlyBoundary } from '../shared/date-range.js';
import type { AuthUserResponse } from './auth.types.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';
import { MailService } from '../mail/mail.service.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';

const INVALID_CREDENTIALS = 'Invalid credentials';
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const EMAIL_FAILURE_LIMIT = 5;
const IP_FAILURE_LIMIT = 20;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const LOGIN_BUCKET_RETENTION_MS = 24 * 60 * 60 * 1000;
const LOGIN_BUCKET_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
// Match the failed-login verification cost without revealing whether an account exists.
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,p=4,t=3$GSJ75WM/pPI0vR/YRweLAA$qIYB5o87i4IDwzrHu7Z1CEonjxGCr6dlD3Q2Mh9Do00';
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

type AuthenticationAuditActor = {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
};

function parseAuditDate(value: string | undefined, endExclusive = false) {
  return parseUtcDateOnlyBoundary(value, endExclusive, {
    format: 'Audit dates must use YYYY-MM-DD format.',
    invalid: 'Invalid audit date.',
  });
}

@Injectable()
export class AuthService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuthService.name);
  private loginBucketCleanupTimer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    @Optional() private readonly mailService?: MailService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.cleanupExpiredAuthenticationEntries();
    this.loginBucketCleanupTimer = setInterval(() => {
      void this.cleanupExpiredAuthenticationEntries();
    }, LOGIN_BUCKET_CLEANUP_INTERVAL_MS);
    this.loginBucketCleanupTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.loginBucketCleanupTimer) {
      clearInterval(this.loginBucketCleanupTimer);
      this.loginBucketCleanupTimer = undefined;
    }
  }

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

    const emailRequestAllowed = await this.recordLoginFailure(
      emailBucketKey,
      EMAIL_FAILURE_LIMIT,
      now,
    );
    const ipRequestAllowed = ipBucketKey
      ? await this.recordLoginFailure(ipBucketKey, IP_FAILURE_LIMIT, now)
      : true;
    if (!emailRequestAllowed || !ipRequestAllowed) return;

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
      if (!(await this.lockActiveUser(transaction, resetToken.user.id))) {
        throw new BadRequestException(
          'This password reset link is invalid or expired.',
        );
      }

      const claimedAt = new Date();
      const claimed = await transaction.passwordResetToken.deleteMany({
        where: { id: resetToken.id, expiresAt: { gt: claimedAt } },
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
    const userCandidate = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' }, isActive: true },
      select: { id: true },
    });
    if (!userCandidate) return;

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
    const user = await this.prisma.$transaction(async (transaction) => {
      if (!(await this.lockActiveUser(transaction, userCandidate.id))) {
        return null;
      }

      const activeUser = await transaction.user.findUnique({
        where: { id: userCandidate.id },
        select: { id: true, email: true, name: true },
      });
      if (!activeUser) return null;

      await transaction.passwordResetToken.deleteMany({
        where: { userId: activeUser.id },
      });
      await transaction.passwordResetToken.create({
        data: { userId: activeUser.id, tokenHash, expiresAt },
      });
      return activeUser;
    });
    if (!user) return;

    try {
      await this.mailService?.sendPasswordResetEmail(
        user.email,
        user.name,
        rawToken,
      );
    } catch (error: unknown) {
      await this.prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
      const errorRecord =
        typeof error === 'object' && error !== null
          ? (error as Record<string, unknown>)
          : null;
      const code =
        typeof errorRecord?.code === 'string' &&
        /^[A-Z0-9_-]{1,40}$/i.test(errorRecord.code)
          ? errorRecord.code
          : 'unknown';
      const responseCode =
        typeof errorRecord?.responseCode === 'number' &&
        Number.isSafeInteger(errorRecord.responseCode) &&
        errorRecord.responseCode >= 100 &&
        errorRecord.responseCode <= 599
          ? errorRecord.responseCode
          : 'unknown';
      this.logger.error(
        `Password reset email delivery failed (code=${code}, response=${responseCode}).`,
      );
    }
  }

  private async lockActiveUser(
    transaction: Prisma.TransactionClient,
    userId: string,
  ): Promise<boolean> {
    const users = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "User"
      WHERE "id" = ${userId} AND "isActive" = true
      FOR UPDATE
    `;
    return users.length === 1;
  }

  async findUsers(
    page: unknown = 1,
    limit: unknown = 25,
    searchText?: string,
    roleText?: string,
    statusText?: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const { requestedPage, pageSize } = normalizePagination(page, limit);
    const search = normalizeSearchTerm(searchText);
    const normalizedRole = normalizeOptionalText(
      roleText,
      'Role',
    )?.toUpperCase();
    const normalizedStatus = normalizeOptionalText(
      statusText,
      'User status',
    )?.toUpperCase();
    if (
      normalizedRole &&
      !Object.values(UserRole).includes(normalizedRole as UserRole)
    ) {
      throw new BadRequestException('User role is invalid.');
    }
    if (
      normalizedStatus &&
      normalizedStatus !== 'ACTIVE' &&
      normalizedStatus !== 'INACTIVE'
    ) {
      throw new BadRequestException('User status is invalid.');
    }

    const membershipWhere: Prisma.FactoryMembershipWhereInput = {
      factoryId,
      isActive: true,
      ...(normalizedRole ? { role: normalizedRole as UserRole } : {}),
    };
    const where: Prisma.UserWhereInput = {
      factoryMemberships: { some: membershipWhere },
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { name: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(normalizedStatus ? { isActive: normalizedStatus === 'ACTIVE' } : {}),
    };
    const snapshot = await this.prisma.$transaction(
      async (transaction) => {
        const [total, activeAdminCount] = await Promise.all([
          transaction.user.count({ where }),
          transaction.factoryMembership.count({
            where: {
              factoryId,
              role: UserRole.ADMIN,
              isActive: true,
              user: { isActive: true },
            },
          }),
        ]);
        const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
        const currentPage = resolveCurrentPage(requestedPage, total, pageSize);
        const rawData = await transaction.user.findMany({
          where,
          select: {
            ...SAFE_USER_SELECT,
            factoryMemberships: {
              where: { factoryId, isActive: true },
              select: { role: true },
              take: 1,
            },
          },
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        const data = rawData.map(({ factoryMemberships, ...user }) => ({
          ...user,
          role: factoryMemberships[0]?.role ?? user.role,
        }));

        return { activeAdminCount, currentPage, data, total, totalPages };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return {
      data: snapshot.data,
      meta: {
        page: snapshot.currentPage,
        limit: pageSize,
        total: snapshot.total,
        totalPages: snapshot.totalPages,
        hasNextPage: snapshot.currentPage < snapshot.totalPages,
        hasPreviousPage: snapshot.currentPage > 1 && snapshot.total > 0,
      },
      summary: { activeAdminCount: snapshot.activeAdminCount },
    };
  }

  async findAuditLogs(
    page: unknown = 1,
    limit: unknown = 25,
    searchText?: string,
    fromDateText?: string,
    toDateText?: string,
    factoryId?: string,
  ) {
    const { requestedPage, pageSize } = normalizePagination(page, limit);
    const search = normalizeSearchTerm(searchText);
    const fromDate = parseAuditDate(fromDateText);
    const toDateExclusive = parseAuditDate(toDateText, true);
    if (fromDate && toDateExclusive && fromDate >= toDateExclusive) {
      throw new BadRequestException(
        'Start date must be on or before end date.',
      );
    }
    const filters: Prisma.AuditLogWhereInput[] = [];
    if (factoryId) {
      filters.push(
        factoryId === DEFAULT_FACTORY_ID
          ? { OR: [{ factoryId }, { factoryId: null }] }
          : { factoryId },
      );
    }
    if (fromDate || toDateExclusive) {
      filters.push({
        createdAt: {
          ...(fromDate ? { gte: fromDate } : {}),
          ...(toDateExclusive ? { lt: toDateExclusive } : {}),
        },
      });
    }
    if (search) {
      filters.push({
        OR: [
          { action: { contains: search, mode: 'insensitive' } },
          { entityType: { contains: search, mode: 'insensitive' } },
          { entityId: { contains: search, mode: 'insensitive' } },
          {
            actorEmailSnapshot: {
              contains: search,
              mode: 'insensitive',
            },
          },
          {
            actorNameSnapshot: {
              contains: search,
              mode: 'insensitive',
            },
          },
          {
            actorRoleSnapshot: {
              contains: search,
              mode: 'insensitive',
            },
          },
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
      });
    }
    const where: Prisma.AuditLogWhereInput = { AND: filters };
    const snapshot = await this.prisma.$transaction(
      async (transaction) => {
        const total = await transaction.auditLog.count({ where });
        const totalPages = Math.ceil(total / pageSize);
        const currentPage = resolveCurrentPage(requestedPage, total, pageSize);
        const data = await transaction.auditLog.findMany({
          where,
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: {
            actor: {
              select: { id: true, email: true, name: true, role: true },
            },
          },
        });

        return { currentPage, data, total, totalPages };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return {
      data: snapshot.data,
      meta: {
        page: snapshot.currentPage,
        limit: pageSize,
        total: snapshot.total,
        totalPages: snapshot.totalPages,
        hasNextPage: snapshot.currentPage < snapshot.totalPages,
        hasPreviousPage: snapshot.currentPage > 1 && snapshot.total > 0,
      },
    };
  }

  async createUser(dto: CreateUserDto, factoryId = DEFAULT_FACTORY_ID) {
    const email = dto.email.trim().toLowerCase();
    const name = dto.name.trim();
    const role = dto.role ?? UserRole.OPERATOR;
    if (name.length < 2 || name.length > 100) {
      throw new BadRequestException('Name must contain 2 to 100 characters.');
    }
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
          name,
          passwordHash: await argon2.hash(dto.password),
          role,
          factoryMemberships: {
            create: { factoryId, role },
          },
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

  async updateUser(
    userId: string,
    actorId: string,
    dto: UpdateUserDto,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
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
        await transaction.$queryRaw<Array<{ lock: string }>>`
          SELECT pg_advisory_xact_lock(27491, 1)::text AS "lock"
        `;

        const target = await transaction.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            isActive: true,
            factoryMemberships: {
              where: { isActive: true, role: UserRole.ADMIN },
              select: { factoryId: true },
            },
          },
        });
        if (!target) {
          throw new NotFoundException('User not found.');
        }

        const membership = await transaction.factoryMembership.findUnique({
          where: { userId_factoryId: { userId, factoryId } },
          select: { role: true, isActive: true },
        });
        if (!membership)
          throw new NotFoundException('User is not a member of this factory.');

        if (
          membership.role === UserRole.ADMIN &&
          membership.isActive &&
          dto.role !== undefined &&
          dto.role !== UserRole.ADMIN
        ) {
          const activeAdminCount = await transaction.factoryMembership.count({
            where: {
              factoryId,
              role: UserRole.ADMIN,
              isActive: true,
              user: { isActive: true },
            },
          });
          if (activeAdminCount <= 1) {
            throw new BadRequestException(
              'At least one active factory administrator must remain.',
            );
          }
        }

        if (dto.isActive === false && target.isActive) {
          for (const adminMembership of target.factoryMemberships) {
            const activeAdminCount = await transaction.factoryMembership.count({
              where: {
                factoryId: adminMembership.factoryId,
                role: UserRole.ADMIN,
                isActive: true,
                user: { isActive: true },
              },
            });
            if (activeAdminCount <= 1) {
              throw new BadRequestException(
                'This account is the last administrator of an active factory.',
              );
            }
          }
        }

        const updatedUser = await transaction.user.update({
          where: { id: userId },
          data: {
            isActive: dto.isActive,
            ...(dto.isActive === false
              ? { authVersion: { increment: 1 } }
              : {}),
          },
          select: SAFE_USER_SELECT,
        });
        if (dto.role !== undefined) {
          await transaction.factoryMembership.update({
            where: { userId_factoryId: { userId, factoryId } },
            data: { role: dto.role },
          });
        }
        if (dto.isActive === false) {
          await transaction.passwordResetToken.deleteMany({
            where: { userId },
          });
        }
        return { ...updatedUser, role: dto.role ?? membership.role };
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

    // An IP lock should slow password spraying without locking every valid
    // account behind a shared office or household address. Per-account locks
    // still stop attempts for the specific account before password checking.
    const currentRetryAfter = await this.getLoginRetryAfterSeconds(
      [emailBucketKey],
      now,
    );
    if (currentRetryAfter !== null) {
      await this.recordAuthenticationEvent(
        'AUTH_LOGIN_FAILURE',
        undefined,
        normalizedEmail,
        clientIp,
      );
      throw this.tooManyLoginAttempts(currentRetryAfter, 'account');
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
    try {
      const passwordHash = user?.isActive
        ? user.passwordHash
        : DUMMY_PASSWORD_HASH;
      passwordValid = await argon2.verify(passwordHash, dto.password);
    } catch {
      passwordValid = false;
    }

    if (!user || !user.isActive || !passwordValid) {
      const emailWithinLimit = await this.recordLoginFailure(
        emailBucketKey,
        EMAIL_FAILURE_LIMIT,
        now,
      );
      const ipWithinLimit = ipBucketKey
        ? await this.recordLoginFailure(ipBucketKey, IP_FAILURE_LIMIT, now)
        : true;
      if (!emailWithinLimit || !ipWithinLimit) {
        const retryAfterSeconds =
          (await this.getLoginRetryAfterSeconds(bucketKeys)) ?? 1;
        await this.recordAuthenticationEvent(
          'AUTH_LOGIN_FAILURE',
          user,
          normalizedEmail,
          clientIp,
        );
        throw this.tooManyLoginAttempts(
          retryAfterSeconds,
          emailWithinLimit ? 'ip' : 'account',
        );
      }
      await this.recordAuthenticationEvent(
        'AUTH_LOGIN_FAILURE',
        user,
        normalizedEmail,
        clientIp,
      );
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

    await this.recordAuthenticationEvent(
      'AUTH_LOGIN_SUCCESS',
      user,
      normalizedEmail,
      clientIp,
    );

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

  async logout(userId: string): Promise<{ ok: true }> {
    const invalidated = await this.prisma.user.updateMany({
      where: { id: userId, isActive: true },
      data: { authVersion: { increment: 1 } },
    });
    if (invalidated.count !== 1) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return { ok: true };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, isActive: true },
    });

    if (
      !user ||
      !user.isActive ||
      !(await argon2.verify(user.passwordHash, dto.currentPassword))
    ) {
      throw new UnauthorizedException('Current password is incorrect.');
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException(
        'Choose a new password different from the current password.',
      );
    }

    const passwordHash = await argon2.hash(dto.newPassword);
    await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.user.updateMany({
        where: {
          id: userId,
          isActive: true,
          passwordHash: user.passwordHash,
        },
        data: {
          passwordHash,
          mustChangePassword: false,
          authVersion: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        throw new UnauthorizedException(
          'The account password changed during this request. Sign in again and retry.',
        );
      }

      await transaction.passwordResetToken.deleteMany({
        where: { userId },
      });
    });

    return { ok: true };
  }

  async updateOwnProfile(
    userId: string,
    dto: UpdateProfileDto,
  ): Promise<AuthUserResponse> {
    const name = dto.name.trim();
    if (name.length < 2 || name.length > 100) {
      throw new BadRequestException('Name must contain 2 to 100 characters.');
    }

    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data: { name },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          mustChangePassword: true,
        },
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

  async resetUserPassword(userId: string, actorId: string, password: string) {
    if (userId === actorId) {
      throw new BadRequestException(
        'Use your account password settings to change your own password.',
      );
    }

    try {
      const passwordHash = await argon2.hash(password);
      return await this.prisma.$transaction(async (transaction) => {
        const updatedUser = await transaction.user.update({
          where: { id: userId },
          data: {
            passwordHash,
            mustChangePassword: true,
            authVersion: { increment: 1 },
          },
          select: SAFE_USER_SELECT,
        });
        await transaction.passwordResetToken.deleteMany({
          where: { userId },
        });
        return updatedUser;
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

  private async recordAuthenticationEvent(
    action: 'AUTH_LOGIN_SUCCESS' | 'AUTH_LOGIN_FAILURE',
    actor: AuthenticationAuditActor | null | undefined,
    normalizedEmail: string,
    clientIp?: string,
  ): Promise<void> {
    try {
      const subjectId = actor?.id
        ? actor.id
        : `subject:${this.getLoginBucketKey(`audit-email:${normalizedEmail}`)}`;
      await this.prisma.auditLog.create({
        data: {
          actorId: actor?.id ?? null,
          actorIdSnapshot: actor?.id ?? null,
          actorEmailSnapshot: actor?.email ?? null,
          actorNameSnapshot: actor?.name ?? null,
          actorRoleSnapshot: actor?.role ?? null,
          action,
          entityType: 'auth-session',
          entityId: subjectId,
          after: {
            ...(clientIp
              ? { sourceKey: this.getLoginBucketKey(`audit-ip:${clientIp}`) }
              : {}),
          },
        },
      });
    } catch {
      // Never expose credentials, attempted addresses, or source IPs in logs.
      this.logger.error('Could not record an authentication audit event.');
    }
  }

  private async getLoginRetryAfterSeconds(
    bucketKeys: string[],
    now = new Date(),
  ): Promise<number | null> {
    const lockedBuckets = await this.prisma.loginAttemptBucket.findMany({
      where: {
        key: { in: bucketKeys },
        lockedUntil: { gt: now },
      },
      select: { lockedUntil: true },
    });
    if (lockedBuckets.length === 0) return null;

    const lockExpiresAt = Math.max(
      ...lockedBuckets.map(
        (bucket) => bucket.lockedUntil?.getTime() ?? now.getTime(),
      ),
    );
    return Math.max(1, Math.ceil((lockExpiresAt - now.getTime()) / 1000));
  }

  private tooManyLoginAttempts(
    retryAfterSeconds: number,
    rateLimitScope: 'account' | 'ip',
  ): HttpException {
    return new HttpException(
      {
        message: 'Too many login attempts. Try again later.',
        retryAfterSeconds,
        rateLimitScope,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  private async cleanupExpiredAuthenticationEntries(): Promise<void> {
    const now = new Date();
    const cutoff = new Date(now.getTime() - LOGIN_BUCKET_RETENTION_MS);
    try {
      const [buckets, resetTokens] = await Promise.all([
        this.prisma.loginAttemptBucket.deleteMany({
          where: { updatedAt: { lte: cutoff } },
        }),
        this.prisma.passwordResetToken.deleteMany({
          where: { expiresAt: { lte: now } },
        }),
      ]);
      const removedCount = buckets.count + resetTokens.count;
      if (removedCount > 0) {
        this.logger.log(
          `Removed ${removedCount} expired authentication entries.`,
        );
      }
    } catch {
      this.logger.warn(
        'Expired authentication entries could not be cleaned up.',
      );
    }
  }

  private async recordLoginFailure(
    key: string,
    limit: number,
    now: Date,
  ): Promise<boolean> {
    const windowCutoff = new Date(now.getTime() - LOGIN_WINDOW_MS);
    const lockUntil = new Date(now.getTime() + LOGIN_LOCK_MS);

    const [bucket] = await this.prisma.$queryRaw<Array<{ failures: number }>>`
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
      RETURNING "failures"
    `;
    return bucket !== undefined && bucket.failures <= limit;
  }
}

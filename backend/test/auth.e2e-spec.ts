import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import request from 'supertest';
import { UserRole } from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { AUTH_COOKIE_NAME } from '../src/auth/auth-cookie.js';
import { MailService } from '../src/mail/mail.service.js';
import { assertE2eDatabaseUrl } from './e2e-database.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { DEFAULT_FACTORY_ID } from '../src/factory/factory.constants.js';

type App = Parameters<typeof request>[0];
type PublicUserResponse = {
  id: string;
  email: string;
  role: UserRole;
  isActive: boolean;
};
type ManagedUserResponse = PublicUserResponse & {
  id: string;
  name: string | null;
  mustChangePassword: boolean;
};

const TEST_JWT_SECRET = 'atlas-v2-e2e-jwt-secret-value-not-for-production-use';

function ensureTestJwtSecret(): void {
  const current = process.env.JWT_SECRET?.trim();
  if (!current || current.length < 32) {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
  }
}

function loginAttemptBucketKey(value: string): string {
  return createHmac('sha256', process.env.JWT_SECRET ?? '')
    .update(value)
    .digest('hex');
}

function cookieHeader(response: request.Response): string[] {
  const raw = response.headers['set-cookie'];
  if (!raw) {
    return [];
  }
  return Array.isArray(raw) ? raw : [raw];
}

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let databaseVerified = false;
  let loginClientIp: string | undefined;
  let passwordResetClientIp: string | undefined;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const activeEmail = `auth-e2e-active-${suffix}@atlas.test`;
  const inactiveEmail = `auth-e2e-inactive-${suffix}@atlas.test`;
  const viewerEmail = `auth-e2e-viewer-${suffix}@atlas.test`;
  const adminEmail = `auth-e2e-admin-${suffix}@atlas.test`;
  const resetEmail = `auth-e2e-reset-${suffix}@atlas.test`;
  const changePasswordEmail = `auth-e2e-change-password-${suffix}@atlas.test`;
  const managerEmail = `auth-e2e-manager-${suffix}@atlas.test`;
  const qualityEmail = `auth-e2e-quality-${suffix}@atlas.test`;
  const productionEmail = `auth-e2e-production-${suffix}@atlas.test`;
  const warehouseEmail = `auth-e2e-warehouse-${suffix}@atlas.test`;
  const roleTestLotNo = `AUTH-ROLE-${suffix}`;
  const roleTestBatchNo = `AUTH-ROLE-BATCH-${suffix}`;
  const managedEmail = `auth-e2e-managed-${suffix}@atlas.test`;
  const unknownResetEmail = `auth-e2e-unknown-reset-${suffix}@atlas.test`;
  const password = 'e2e-password-not-a-secret-for-prod';
  const managedPassword = 'e2e-managed-password-not-for-prod';
  const temporaryPassword = 'e2e-temporary-password-not-prod';

  beforeAll(async () => {
    assertE2eDatabaseUrl();
    ensureTestJwtSecret();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue({ isConfigured: () => false })
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.use((request: Request, _response: Response, next: NextFunction) => {
      if (request.path === '/auth/login') loginClientIp = request.ip;
      if (request.path === '/auth/password-reset/request') {
        passwordResetClientIp = request.ip;
      }
      next();
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    const [{ current_database: currentDatabase }] = await prisma.$queryRaw<
      Array<{ current_database: string }>
    >`SELECT current_database()`;
    if (currentDatabase !== 'atlas_e2e') {
      throw new Error(
        'E2E tests connected to a database other than atlas_e2e. Aborting.',
      );
    }
    databaseVerified = true;

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
    });

    await prisma.user.createMany({
      data: [
        {
          email: activeEmail,
          passwordHash,
          name: 'E2E Active',
          role: UserRole.OPERATOR,
          isActive: true,
        },
        {
          email: inactiveEmail,
          passwordHash,
          name: 'E2E Inactive',
          role: UserRole.OPERATOR,
          isActive: false,
        },
        {
          email: viewerEmail,
          passwordHash,
          name: 'E2E Viewer',
          role: UserRole.VIEWER,
          isActive: true,
        },
        {
          email: adminEmail,
          passwordHash,
          name: 'E2E Admin',
          role: UserRole.ADMIN,
          isActive: true,
        },
        {
          email: resetEmail,
          passwordHash,
          name: 'E2E Password Reset',
          role: UserRole.OPERATOR,
          isActive: true,
        },
        {
          email: changePasswordEmail,
          passwordHash,
          name: 'E2E Change Password',
          role: UserRole.OPERATOR,
          isActive: true,
        },
        {
          email: managerEmail,
          passwordHash,
          name: 'E2E Responsible Manager',
          role: UserRole.RESPONSIBLE_MANAGER,
          isActive: true,
        },
        {
          email: qualityEmail,
          passwordHash,
          name: 'E2E Quality',
          role: UserRole.QUALITY,
          isActive: true,
        },
        {
          email: productionEmail,
          passwordHash,
          name: 'E2E Production',
          role: UserRole.PRODUCTION,
          isActive: true,
        },
        {
          email: warehouseEmail,
          passwordHash,
          name: 'E2E Warehouse',
          role: UserRole.WAREHOUSE,
          isActive: true,
        },
      ],
    });
    const seededUsers = await prisma.user.findMany({
      where: {
        email: {
          in: [
            activeEmail,
            inactiveEmail,
            viewerEmail,
            adminEmail,
            resetEmail,
            changePasswordEmail,
            managerEmail,
            qualityEmail,
            productionEmail,
            warehouseEmail,
          ],
        },
      },
      select: { id: true, role: true },
    });
    await prisma.factoryMembership.createMany({
      data: seededUsers.map((user) => ({
        userId: user.id,
        factoryId: DEFAULT_FACTORY_ID,
        role: user.role,
      })),
    });
  });

  afterAll(async () => {
    if (
      prisma &&
      databaseVerified &&
      process.env.ATLAS_E2E_DISPOSABLE !== 'true'
    ) {
      const roleTestMaterial = await prisma.rawMaterial.findFirst({
        where: { lotNo: roleTestLotNo },
        select: { id: true },
      });
      if (roleTestMaterial) {
        await prisma.labAnalysis.deleteMany({
          where: { rawMaterialId: roleTestMaterial.id },
        });
        await prisma.coaDocument.deleteMany({
          where: { rawMaterialId: roleTestMaterial.id },
        });
        await prisma.stockMovement.deleteMany({
          where: { rawMaterialId: roleTestMaterial.id },
        });
        await prisma.rawMaterial.delete({
          where: { id: roleTestMaterial.id },
        });
      }
      await prisma.productionBatch.deleteMany({
        where: { batchNo: roleTestBatchNo },
      });
      await prisma.user.deleteMany({
        where: {
          email: {
            in: [
              activeEmail,
              inactiveEmail,
              viewerEmail,
              adminEmail,
              resetEmail,
              changePasswordEmail,
              managerEmail,
              qualityEmail,
              productionEmail,
              warehouseEmail,
              managedEmail,
              unknownResetEmail,
            ],
          },
        },
      });
      const fixtureEmails = [
        activeEmail,
        inactiveEmail,
        viewerEmail,
        adminEmail,
        resetEmail,
        changePasswordEmail,
        managerEmail,
        qualityEmail,
        productionEmail,
        warehouseEmail,
        managedEmail,
        unknownResetEmail,
      ];
      const fixtureBucketKeys = fixtureEmails.flatMap((email) => [
        loginAttemptBucketKey(`email:${email}`),
        loginAttemptBucketKey(`password-reset:email:${email}`),
      ]);
      if (loginClientIp) {
        fixtureBucketKeys.push(loginAttemptBucketKey(`ip:${loginClientIp}`));
      }
      if (passwordResetClientIp) {
        fixtureBucketKeys.push(
          loginAttemptBucketKey(`password-reset:ip:${passwordResetClientIp}`),
        );
      }
      await prisma.loginAttemptBucket.deleteMany({
        where: { key: { in: fixtureBucketKeys } },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('rejects a wrong password with 401 and no auth cookie', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: activeEmail, password: 'wrong-password' })
      .expect(401);

    expect(response.body).not.toHaveProperty('passwordHash');
    const cookies = cookieHeader(response).join(';');
    expect(cookies).not.toContain(`${AUTH_COOKIE_NAME}=`);

    const failedEvent = await prisma.auditLog.findFirst({
      where: {
        action: 'AUTH_LOGIN_FAILURE',
        entityType: 'auth-session',
        actorIdSnapshot: (
          await prisma.user.findUniqueOrThrow({
            where: { email: activeEmail },
            select: { id: true },
          })
        ).id,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(failedEvent).toMatchObject({
      actorEmailSnapshot: activeEmail,
      actorNameSnapshot: 'E2E Active',
      actorRoleSnapshot: UserRole.OPERATOR,
      after: {
        sourceKey: loginAttemptBucketKey(`audit-ip:${loginClientIp}`),
      },
    });
  });

  it('rejects an inactive user with 401', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: inactiveEmail, password })
      .expect(401);
  });

  it('sets an HttpOnly cookie on login and returns the public user', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: activeEmail, password })
      .expect(200);

    const user = response.body as PublicUserResponse;
    expect(user.email).toBe(activeEmail);
    expect(user.role).toBe(UserRole.OPERATOR);
    expect(response.body).not.toHaveProperty('passwordHash');
    expect(response.body).not.toHaveProperty('token');

    const cookies = cookieHeader(response);
    expect(
      cookies.some((item) => item.startsWith(`${AUTH_COOKIE_NAME}=`)),
    ).toBe(true);
    expect(cookies.some((item) => /httponly/i.test(item))).toBe(true);
    const loginEvent = await prisma.auditLog.findFirst({
      where: {
        action: 'AUTH_LOGIN_SUCCESS',
        entityType: 'auth-session',
        actorIdSnapshot: user.id,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(loginEvent).toMatchObject({
      actorEmailSnapshot: activeEmail,
      actorNameSnapshot: 'E2E Active',
      actorRoleSnapshot: UserRole.OPERATOR,
    });
  });

  it('returns the current user from GET /auth/me with the cookie', async () => {
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: activeEmail, password })
      .expect(200);

    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookieHeader(login))
      .expect(200);

    const user = me.body as PublicUserResponse;
    expect(user.email).toBe(activeEmail);
    expect(user.isActive).toBe(true);
    expect(me.body).not.toHaveProperty('passwordHash');
  });

  it('rejects GET /auth/me without a cookie', async () => {
    await request(app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('enforces warehouse, production, and quality write permissions in the API', async () => {
    const [qualityLogin, productionLogin, warehouseLogin] = await Promise.all([
      request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: qualityEmail, password }),
      request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: productionEmail, password }),
      request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: warehouseEmail, password }),
    ]);
    expect(qualityLogin.status).toBe(200);
    expect(productionLogin.status).toBe(200);
    expect(warehouseLogin.status).toBe(200);

    const rawMaterialInput = {
      lotNo: roleTestLotNo,
      name: 'Role access test material',
      supplier: 'Atlas E2E',
      warehouse: 'Test warehouse',
      quantity: 10,
      remaining: 10,
      unit: 'kg',
    };
    await request(app.getHttpServer())
      .post('/raw-materials')
      .set('Cookie', cookieHeader(qualityLogin))
      .send(rawMaterialInput)
      .expect(403);
    await request(app.getHttpServer())
      .post('/raw-materials')
      .set('Cookie', cookieHeader(productionLogin))
      .send(rawMaterialInput)
      .expect(403);
    const createdRawMaterial = await request(app.getHttpServer())
      .post('/raw-materials')
      .set('Cookie', cookieHeader(warehouseLogin))
      .send(rawMaterialInput)
      .expect(201);
    const rawMaterialId = (createdRawMaterial.body as { id: string }).id;

    const firstCoa = await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/coa`)
      .set('Cookie', cookieHeader(warehouseLogin))
      .send({ documentName: 'Role test COA', documentNo: `${suffix}-QA` })
      .expect(201);
    const firstCoaId = (firstCoa.body as { id: string }).id;
    await request(app.getHttpServer())
      .put(`/raw-materials/${rawMaterialId}/coa/${firstCoaId}/status`)
      .set('Cookie', cookieHeader(warehouseLogin))
      .send({ status: 'APPROVED' })
      .expect(403);
    await request(app.getHttpServer())
      .put(`/raw-materials/${rawMaterialId}/coa/${firstCoaId}/status`)
      .set('Cookie', cookieHeader(qualityLogin))
      .send({ status: 'APPROVED' })
      .expect(200);

    const secondCoa = await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/coa`)
      .set('Cookie', cookieHeader(warehouseLogin))
      .send({ documentName: 'Manager test COA', documentNo: `${suffix}-MGR` })
      .expect(201);
    const managerLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: managerEmail, password })
      .expect(200);
    await request(app.getHttpServer())
      .put(
        `/raw-materials/${rawMaterialId}/coa/${(secondCoa.body as { id: string }).id}/status`,
      )
      .set('Cookie', cookieHeader(managerLogin))
      .send({ status: 'APPROVED' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/analysis`)
      .set('Cookie', cookieHeader(warehouseLogin))
      .send({ analysisNo: `${suffix}-ANALYSIS` })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/analysis`)
      .set('Cookie', cookieHeader(qualityLogin))
      .send({ analysisNo: `${suffix}-ANALYSIS`, laboratory: 'Atlas E2E' })
      .expect(201);

    const productionBatchInput = {
      batchNo: roleTestBatchNo,
      productName: 'Role access test product',
      plannedQuantity: 5,
      unit: 'kg',
    };
    await request(app.getHttpServer())
      .post('/production-batches')
      .set('Cookie', cookieHeader(warehouseLogin))
      .send(productionBatchInput)
      .expect(403);
    await request(app.getHttpServer())
      .post('/production-batches')
      .set('Cookie', cookieHeader(productionLogin))
      .send(productionBatchInput)
      .expect(201);
  });

  it('clears the cookie on logout so /auth/me fails afterwards', async () => {
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: activeEmail, password })
      .expect(200);

    const logout = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', cookieHeader(login))
      .expect(200);

    const user = login.body as PublicUserResponse;
    const logoutEvent = await prisma.auditLog.findFirst({
      where: {
        action: 'POST /auth/logout',
        entityType: 'auth-session',
        actorIdSnapshot: user.id,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(logoutEvent).toMatchObject({
      actorEmailSnapshot: activeEmail,
      actorNameSnapshot: 'E2E Active',
      actorRoleSnapshot: UserRole.OPERATOR,
    });
    if (!logoutEvent) throw new Error('Logout audit event was not recorded.');
    await expect(
      prisma.auditLog.update({
        where: { id: logoutEvent.id },
        data: { action: 'TAMPERED' },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.auditLog.delete({ where: { id: logoutEvent.id } }),
    ).rejects.toThrow();

    const cleared = cookieHeader(logout).join(';');
    expect(cleared.toLowerCase()).toMatch(/max-age=0|expires=/i);

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookieHeader(logout))
      .expect(401);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookieHeader(login))
      .expect(401);
  });

  it('resets a password once and invalidates the previous session', async () => {
    const originalLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: resetEmail, password })
      .expect(200);
    const rawToken = randomBytes(32).toString('base64url');
    await prisma.passwordResetToken.create({
      data: {
        user: { connect: { email: resetEmail } },
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });

    await request(app.getHttpServer())
      .post('/auth/password-reset/confirm')
      .send({ token: rawToken, password: 'new-e2e-password-value' })
      .expect(200)
      .expect({ ok: true });

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookieHeader(originalLogin))
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/password-reset/confirm')
      .send({ token: rawToken, password: 'replayed-e2e-password-value' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: resetEmail, password })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: resetEmail, password: 'new-e2e-password-value' })
      .expect(200);
  });

  it('changes own password, invalidates the old session, and clears the login cookie', async () => {
    const originalLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: changePasswordEmail, password })
      .expect(200);

    await request(app.getHttpServer())
      .patch('/auth/me/password')
      .set('Cookie', cookieHeader(originalLogin))
      .send({
        currentPassword: 'incorrect-current-password',
        newPassword: 'e2e-new-account-password-value',
      })
      .expect(401);
    await request(app.getHttpServer())
      .patch('/auth/me/password')
      .set('Cookie', cookieHeader(originalLogin))
      .send({ currentPassword: password, newPassword: password })
      .expect(400);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookieHeader(originalLogin))
      .expect(200);

    const changed = await request(app.getHttpServer())
      .patch('/auth/me/password')
      .set('Cookie', cookieHeader(originalLogin))
      .send({
        currentPassword: password,
        newPassword: 'e2e-new-account-password-value',
      })
      .expect(200)
      .expect({ ok: true });

    expect(cookieHeader(changed).join(';').toLowerCase()).toMatch(
      /max-age=0|expires=/i,
    );
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookieHeader(originalLogin))
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: changePasswordEmail, password })
      .expect(401);
    const newLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: changePasswordEmail,
        password: 'e2e-new-account-password-value',
      })
      .expect(200);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookieHeader(newLogin))
      .expect(200);
  });

  it('returns a generic response and stores no reset token when SMTP is disabled', async () => {
    const knownAccount = await request(app.getHttpServer())
      .post('/auth/password-reset/request')
      .send({ email: resetEmail })
      .expect(202);
    const unknownAccount = await request(app.getHttpServer())
      .post('/auth/password-reset/request')
      .send({ email: unknownResetEmail })
      .expect(202);

    const expectedResponse = {
      message:
        'If an active account exists for that email, reset instructions will be sent.',
      emailDeliveryConfigured: false,
    };
    expect(knownAccount.body).toEqual(expectedResponse);
    expect(unknownAccount.body).toEqual(expectedResponse);

    const resetUser = await prisma.user.findUnique({
      where: { email: resetEmail },
      select: { id: true },
    });
    if (!resetUser) throw new Error('Password reset fixture user is missing.');

    await expect(
      prisma.passwordResetToken.count({ where: { userId: resetUser.id } }),
    ).resolves.toBe(0);
  });

  it('does not register a public signup route', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: activeEmail, password })
      .expect(404);
  });

  it('refuses to run e2e tests against the application database', () => {
    const e2eDatabaseUrl = process.env.E2E_DATABASE_URL;
    const databaseUrl = process.env.DATABASE_URL;
    if (!e2eDatabaseUrl) {
      throw new Error('E2E_DATABASE_URL must be set by the test setup.');
    }

    try {
      process.env.E2E_DATABASE_URL = e2eDatabaseUrl.replace(
        '/atlas_e2e',
        '/atlas',
      );
      expect(() => assertE2eDatabaseUrl()).toThrow(
        'points at the application database atlas',
      );

      process.env.E2E_DATABASE_URL = e2eDatabaseUrl.replace(
        '/atlas_e2e',
        '/atlas_other',
      );
      expect(() => assertE2eDatabaseUrl()).toThrow(
        'must use database name atlas_e2e',
      );
    } finally {
      process.env.E2E_DATABASE_URL = e2eDatabaseUrl;
      if (databaseUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = databaseUrl;
    }
  });

  it('requires a session across business APIs while keeping health public', async () => {
    const protectedPaths = [
      '/raw-materials',
      '/raw-materials/e2e-auth-check',
      '/raw-materials/e2e-auth-check/traceability',
      '/raw-materials/e2e-auth-check/analysis',
      '/raw-materials/e2e-auth-check/coa',
      '/raw-materials/e2e-auth-check/stock-movements',
      '/production-batches',
      '/production-batches/dashboard',
      '/production-batches/search?q=atlas',
      '/stock-movements/recent',
      '/auth/users',
      '/auth/audit-logs',
    ];

    await Promise.all(
      protectedPaths.map((path) =>
        request(app.getHttpServer()).get(path).expect(401),
      ),
    );
    await request(app.getHttpServer()).get('/health').expect(200);
  });

  it('requires a session and admin role on user-management operations', async () => {
    const adminOnlyRequests = [
      () => request(app.getHttpServer()).get('/auth/users'),
      () => request(app.getHttpServer()).get('/auth/audit-logs'),
      () =>
        request(app.getHttpServer())
          .post('/auth/users')
          .send({ email: 'not-an-email' }),
      () =>
        request(app.getHttpServer())
          .patch('/auth/users/00000000-0000-4000-8000-000000000099')
          .send({ email: 'not-an-email' }),
      () =>
        request(app.getHttpServer())
          .patch('/auth/users/00000000-0000-4000-8000-000000000099/password')
          .send({ password: 'short' }),
    ];

    await Promise.all(
      adminOnlyRequests.map((makeRequest) => makeRequest().expect(401)),
    );

    const viewerLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: viewerEmail, password })
      .expect(200);
    const viewerCookie = cookieHeader(viewerLogin);

    await Promise.all(
      adminOnlyRequests.map((makeRequest) =>
        makeRequest().set('Cookie', viewerCookie).expect(403),
      ),
    );

    await request(app.getHttpServer())
      .patch('/auth/me/password')
      .send({})
      .expect(401);
  });

  it('enforces VIEWER and OPERATOR write-role boundaries across business APIs', async () => {
    const viewerLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: viewerEmail, password })
      .expect(200);
    const viewerCookie = cookieHeader(viewerLogin);

    const viewerDeniedRequests = [
      () =>
        request(app.getHttpServer()).post('/raw-materials').send({ name: 123 }),
      () =>
        request(app.getHttpServer())
          .put('/raw-materials/e2e-rbac-missing')
          .send({ name: 123 }),
      () =>
        request(app.getHttpServer()).delete('/raw-materials/e2e-rbac-missing'),
      () =>
        request(app.getHttpServer())
          .post('/raw-materials/e2e-rbac-missing/analysis')
          .send({ analysisNo: 123 }),
      () =>
        request(app.getHttpServer())
          .put(
            '/raw-materials/e2e-rbac-missing/analysis/e2e-rbac-analysis/status',
          )
          .send({ status: 'INVALID' }),
      () =>
        request(app.getHttpServer())
          .post('/raw-materials/e2e-rbac-missing/coa')
          .send({ documentName: 123 }),
      () =>
        request(app.getHttpServer())
          .put('/raw-materials/e2e-rbac-missing/coa/e2e-rbac-coa/status')
          .send({ status: 'INVALID' }),
      () =>
        request(app.getHttpServer())
          .post('/raw-materials/e2e-rbac-missing/stock-movements')
          .send({ type: 'INVALID' }),
      () =>
        request(app.getHttpServer())
          .post('/production-batches')
          .send({ batchNo: 123 }),
      () =>
        request(app.getHttpServer())
          .put('/production-batches/e2e-rbac-batch/status')
          .send({ status: 'INVALID' }),
      () =>
        request(app.getHttpServer())
          .post('/production-batches/e2e-rbac-batch/materials')
          .send({ rawMaterialId: 123 }),
    ];

    await Promise.all(
      viewerDeniedRequests.map((makeRequest) =>
        makeRequest().set('Cookie', viewerCookie).expect(403),
      ),
    );

    const operatorLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: activeEmail, password })
      .expect(200);
    const operatorCookie = cookieHeader(operatorLogin);
    const adminOnlyRequests = [
      () =>
        request(app.getHttpServer()).delete('/raw-materials/e2e-rbac-missing'),
      () =>
        request(app.getHttpServer()).delete(
          '/raw-materials/e2e-rbac-missing/analysis/e2e-rbac-analysis',
        ),
      () =>
        request(app.getHttpServer())
          .put('/raw-materials/e2e-rbac-missing/coa/e2e-rbac-coa/status')
          .send({ status: 'INVALID' }),
      () =>
        request(app.getHttpServer()).delete(
          '/raw-materials/e2e-rbac-missing/coa/e2e-rbac-coa',
        ),
      () =>
        request(app.getHttpServer()).delete(
          '/production-batches/e2e-rbac-batch/materials/e2e-rbac-lot',
        ),
    ];

    await Promise.all(
      adminOnlyRequests.map((makeRequest) =>
        makeRequest().set('Cookie', operatorCookie).expect(403),
      ),
    );
  });

  it('allows all active roles to read business data and reserves user management for admins', async () => {
    const roleCases = [
      { email: activeEmail, role: UserRole.OPERATOR },
      { email: viewerEmail, role: UserRole.VIEWER },
      { email: adminEmail, role: UserRole.ADMIN },
    ];

    for (const roleCase of roleCases) {
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: roleCase.email, password })
        .expect(200);
      const cookie = cookieHeader(login);

      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Cookie', cookie)
        .expect(200);
      expect((me.body as PublicUserResponse).role).toBe(roleCase.role);

      await request(app.getHttpServer())
        .get('/raw-materials')
        .set('Cookie', cookie)
        .expect(200);

      await request(app.getHttpServer())
        .get('/auth/users')
        .set('Cookie', cookie)
        .expect(roleCase.role === UserRole.ADMIN ? 200 : 403);
    }
  });

  it('lets admins manage users without exposing credentials and revokes old sessions on password reset', async () => {
    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: adminEmail, password })
      .expect(200);
    const adminCookie = cookieHeader(adminLogin);

    const created = await request(app.getHttpServer())
      .post('/auth/users')
      .set('Cookie', adminCookie)
      .send({
        email: managedEmail,
        name: 'E2E Managed User',
        password: managedPassword,
        role: UserRole.OPERATOR,
      })
      .expect(201);
    const createdUser = created.body as ManagedUserResponse;

    expect(createdUser).toMatchObject({
      email: managedEmail,
      name: 'E2E Managed User',
      role: UserRole.OPERATOR,
      isActive: true,
    });
    expect(createdUser).not.toHaveProperty('passwordHash');

    const filteredUsersResponse = await request(app.getHttpServer())
      .get('/auth/users')
      .query({ search: managedEmail, role: 'operator', status: 'active' })
      .set('Cookie', adminCookie)
      .expect(200);
    const filteredUsers = filteredUsersResponse.body as {
      data: ManagedUserResponse[];
    };
    expect(filteredUsers.data).toHaveLength(1);
    expect(filteredUsers.data[0]).toMatchObject({
      email: managedEmail,
      role: UserRole.OPERATOR,
      isActive: true,
    });
    expect(filteredUsers.data[0]).not.toHaveProperty('passwordHash');

    const originalLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: managedEmail, password: managedPassword })
      .expect(200);
    const originalCookie = cookieHeader(originalLogin);

    const resetResponse = await request(app.getHttpServer())
      .patch(`/auth/users/${createdUser.id}/password`)
      .set('Cookie', adminCookie)
      .send({ password: temporaryPassword })
      .expect(200);
    const reset = resetResponse.body as ManagedUserResponse;
    expect(reset).toMatchObject({
      email: managedEmail,
      mustChangePassword: true,
    });
    expect(reset).not.toHaveProperty('passwordHash');

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', originalCookie)
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: managedEmail, password: managedPassword })
      .expect(401);

    const temporaryLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: managedEmail, password: temporaryPassword })
      .expect(200);
    const temporaryCookie = cookieHeader(temporaryLogin);
    expect(temporaryLogin.body).toMatchObject({
      email: managedEmail,
      mustChangePassword: true,
    });
    expect(temporaryLogin.body).not.toHaveProperty('passwordHash');

    const updatedRoleResponse = await request(app.getHttpServer())
      .patch(`/auth/users/${createdUser.id}`)
      .set('Cookie', adminCookie)
      .send({ role: UserRole.VIEWER })
      .expect(200);
    const updatedRole = updatedRoleResponse.body as ManagedUserResponse;
    expect(updatedRole).toMatchObject({
      email: managedEmail,
      role: UserRole.VIEWER,
      isActive: true,
    });
    expect(updatedRole).not.toHaveProperty('passwordHash');

    await request(app.getHttpServer())
      .patch(`/auth/users/${createdUser.id}`)
      .set('Cookie', adminCookie)
      .send({ isActive: false })
      .expect(200);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', temporaryCookie)
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: managedEmail, password: temporaryPassword })
      .expect(401);
  });
});

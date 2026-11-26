import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import {
  AnalysisStatus,
  CoaStatus,
  MaterialReleaseStatus,
  ProductionBatchStatus,
  StockMovementType,
  UserRole,
} from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { AUTH_COOKIE_NAME } from '../src/auth/auth-cookie.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { DEFAULT_FACTORY_ID } from '../src/factory/factory.constants.js';
import { assertE2eDatabaseUrl } from './e2e-database.js';

type App = Parameters<typeof request>[0];

const TEST_JWT_SECRET = 'atlas-v2-coa-e2e-jwt-secret-not-for-production';
const PDF_CONTENT = Buffer.from('%PDF-1.7\nAtlas COA E2E fixture\n%%EOF\n');

function ensureTestJwtSecret(): void {
  const current = process.env.JWT_SECRET?.trim();
  if (!current || current.length < 32) {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
  }
}

function cookieHeader(response: request.Response): string[] {
  const raw = response.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

describe('COA file upload and download (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let databaseVerified = false;
  let userId: string;
  let adminUserId: string;
  let rawMaterialId: string;
  let coaId: string;
  let analysisId: string;
  let fractionalRawMaterialId: string;
  let productionRawMaterialId: string;
  let productionBatchId: string;
  const productionGuardRawMaterialIds: string[] = [];
  const productionGuardBatchIds: string[] = [];
  let authCookie: string[];
  let adminCookie: string[];
  let uploadDirectory: string;
  const previousUploadDirectory = process.env.COA_UPLOAD_DIR;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const email = `coa-file-e2e-${suffix}@atlas.test`;
  const adminEmail = `coa-file-admin-e2e-${suffix}@atlas.test`;
  const password = 'coa-file-e2e-password-not-for-production';

  beforeAll(async () => {
    assertE2eDatabaseUrl();
    ensureTestJwtSecret();
    uploadDirectory = await mkdtemp(join(tmpdir(), 'atlas-coa-e2e-'));
    process.env.COA_UPLOAD_DIR = uploadDirectory;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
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
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        name: 'COA File E2E',
        role: UserRole.OPERATOR,
        factoryMemberships: {
          create: {
            factoryId: DEFAULT_FACTORY_ID,
            role: UserRole.OPERATOR,
          },
        },
      },
      select: { id: true },
    });
    userId = user.id;

    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        name: 'COA Admin E2E',
        role: UserRole.ADMIN,
        factoryMemberships: {
          create: {
            factoryId: DEFAULT_FACTORY_ID,
            role: UserRole.ADMIN,
          },
        },
      },
      select: { id: true },
    });
    adminUserId = admin.id;

    const rawMaterial = await prisma.rawMaterial.create({
      data: {
        lotNo: `COA-E2E-${suffix}`,
        name: 'E2E COA Material',
        supplier: 'E2E Fixture Supplier',
        warehouse: 'E2E Fixture Warehouse',
        quantity: 10,
        remaining: 10,
        unit: 'kg',
        coaStatus: CoaStatus.PENDING,
        analysisStatus: AnalysisStatus.COMPLETED,
        releaseStatus: MaterialReleaseStatus.QUARANTINE,
      },
      select: { id: true },
    });
    rawMaterialId = rawMaterial.id;

    const coa = await prisma.coaDocument.create({
      data: {
        rawMaterialId,
        documentName: 'COA test/lot',
        documentNo: `COA-E2E-${suffix}`,
        status: CoaStatus.PENDING,
      },
      select: { id: true },
    });
    coaId = coa.id;

    const analysis = await prisma.labAnalysis.create({
      data: {
        rawMaterialId,
        analysisNo: `ANALYSIS-E2E-${suffix}`,
        status: AnalysisStatus.COMPLETED,
        completedAt: new Date(),
      },
      select: { id: true },
    });
    analysisId = analysis.id;

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    authCookie = cookieHeader(login);
    if (
      !authCookie.some((cookie) => cookie.startsWith(`${AUTH_COOKIE_NAME}=`))
    ) {
      throw new Error('E2E login did not issue an authentication cookie.');
    }

    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: adminEmail, password })
      .expect(200);
    adminCookie = cookieHeader(adminLogin);
  });

  afterAll(async () => {
    try {
      if (
        prisma &&
        databaseVerified &&
        process.env.ATLAS_E2E_DISPOSABLE !== 'true'
      ) {
        if (rawMaterialId) {
          await prisma.labAnalysis.deleteMany({ where: { rawMaterialId } });
          await prisma.coaDocument.deleteMany({ where: { rawMaterialId } });
          await prisma.stockMovement.deleteMany({ where: { rawMaterialId } });
          await prisma.rawMaterial.deleteMany({ where: { id: rawMaterialId } });
        }
        if (fractionalRawMaterialId) {
          await prisma.stockMovement.deleteMany({
            where: { rawMaterialId: fractionalRawMaterialId },
          });
          await prisma.coaDocument.deleteMany({
            where: { rawMaterialId: fractionalRawMaterialId },
          });
          await prisma.rawMaterial.deleteMany({
            where: { id: fractionalRawMaterialId },
          });
        }
        if (productionBatchId) {
          await prisma.productionBatch.deleteMany({
            where: { id: productionBatchId },
          });
        }
        if (productionRawMaterialId) {
          await prisma.labAnalysis.deleteMany({
            where: { rawMaterialId: productionRawMaterialId },
          });
          await prisma.coaDocument.deleteMany({
            where: { rawMaterialId: productionRawMaterialId },
          });
          await prisma.stockMovement.deleteMany({
            where: { rawMaterialId: productionRawMaterialId },
          });
          await prisma.rawMaterial.deleteMany({
            where: { id: productionRawMaterialId },
          });
        }
        for (const guardedBatchId of productionGuardBatchIds) {
          await prisma.productionBatch.deleteMany({
            where: { id: guardedBatchId },
          });
        }
        for (const guardedMaterialId of productionGuardRawMaterialIds) {
          await prisma.labAnalysis.deleteMany({
            where: { rawMaterialId: guardedMaterialId },
          });
          await prisma.coaDocument.deleteMany({
            where: { rawMaterialId: guardedMaterialId },
          });
          await prisma.stockMovement.deleteMany({
            where: { rawMaterialId: guardedMaterialId },
          });
          await prisma.rawMaterial.deleteMany({
            where: { id: guardedMaterialId },
          });
        }
        if (userId) {
          await prisma.user.deleteMany({ where: { id: userId } });
        }
        if (adminUserId) {
          await prisma.user.deleteMany({ where: { id: adminUserId } });
        }
      }
    } finally {
      try {
        if (app) await app.close();
      } finally {
        try {
          if (uploadDirectory) {
            await rm(uploadDirectory, { recursive: true, force: true });
          }
        } finally {
          if (previousUploadDirectory === undefined) {
            delete process.env.COA_UPLOAD_DIR;
          } else {
            process.env.COA_UPLOAD_DIR = previousUploadDirectory;
          }
        }
      }
    }
  });

  it('requires an authenticated session to upload a COA attachment', async () => {
    await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/coa/${coaId}/file`)
      .attach('file', PDF_CONTENT, {
        filename: 'certificate.pdf',
        contentType: 'application/pdf',
      })
      .expect(401);
  });

  it('returns 404 when the COA document has no uploaded attachment', async () => {
    await request(app.getHttpServer())
      .get(`/raw-materials/${rawMaterialId}/coa/${coaId}/file`)
      .set('Cookie', authCookie)
      .expect(404);
  });

  it('requires an authenticated session to download a COA attachment', async () => {
    await request(app.getHttpServer())
      .get(`/raw-materials/${rawMaterialId}/coa/${coaId}/file`)
      .expect(401);
  });

  it('rejects a PDF MIME type when the file signature is not a PDF', async () => {
    await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/coa/${coaId}/file`)
      .set('Cookie', authCookie)
      .attach('file', Buffer.from('not a PDF'), {
        filename: 'certificate.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);

    const coa = await prisma.coaDocument.findUnique({
      where: { id: coaId },
      select: { fileUrl: true },
    });
    expect(coa?.fileUrl).toBeNull();
  });

  it('rejects files above 10 MiB without changing the COA or storing a file', async () => {
    const oversizedPdf = Buffer.alloc(10 * 1024 * 1024 + 1, 0x41);

    await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/coa/${coaId}/file`)
      .set('Cookie', authCookie)
      .attach('file', oversizedPdf, {
        filename: 'oversized.pdf',
        contentType: 'application/pdf',
      })
      .expect(413);

    const coa = await prisma.coaDocument.findUnique({
      where: { id: coaId },
      select: { fileUrl: true, status: true },
    });
    expect(coa).toEqual({ fileUrl: null, status: CoaStatus.PENDING });
    await expect(readdir(uploadDirectory)).resolves.toEqual([]);
  });

  it('allows only an admin to approve COA status', async () => {
    await request(app.getHttpServer())
      .put(`/raw-materials/${rawMaterialId}/coa/${coaId}/status`)
      .set('Cookie', authCookie)
      .send({ status: CoaStatus.APPROVED })
      .expect(403);

    const unchanged = await prisma.coaDocument.findUnique({
      where: { id: coaId },
      select: { status: true },
    });
    expect(unchanged?.status).toBe(CoaStatus.PENDING);

    const approved = await request(app.getHttpServer())
      .put(`/raw-materials/${rawMaterialId}/coa/${coaId}/status`)
      .set('Cookie', adminCookie)
      .send({ status: CoaStatus.APPROVED })
      .expect(200);
    const approvedBody = approved.body as { status: CoaStatus };
    expect(approvedBody.status).toBe(CoaStatus.APPROVED);

    const releasedLot = await prisma.rawMaterial.findUnique({
      where: { id: rawMaterialId },
      select: { coaStatus: true, releaseStatus: true },
    });
    expect(releasedLot).toEqual({
      coaStatus: CoaStatus.APPROVED,
      releaseStatus: MaterialReleaseStatus.AVAILABLE,
    });
  });

  it('syncs release status when a completed analysis is reopened and completed again', async () => {
    const statusUrl = `/raw-materials/${rawMaterialId}/analysis/${analysisId}/status`;
    const reopened = await request(app.getHttpServer())
      .put(statusUrl)
      .set('Cookie', authCookie)
      .send({ status: AnalysisStatus.IN_PROGRESS })
      .expect(200);
    expect(reopened.body).toMatchObject({
      status: AnalysisStatus.IN_PROGRESS,
      completedAt: null,
    });

    const quarantinedLot = await prisma.rawMaterial.findUnique({
      where: { id: rawMaterialId },
      select: { analysisStatus: true, coaStatus: true, releaseStatus: true },
    });
    expect(quarantinedLot).toEqual({
      analysisStatus: AnalysisStatus.IN_PROGRESS,
      coaStatus: CoaStatus.APPROVED,
      releaseStatus: MaterialReleaseStatus.QUARANTINE,
    });

    const completed = await request(app.getHttpServer())
      .put(statusUrl)
      .set('Cookie', authCookie)
      .send({ status: AnalysisStatus.COMPLETED })
      .expect(200);
    const completedBody = completed.body as {
      status: AnalysisStatus;
      completedAt: string | null;
    };
    expect(completedBody.status).toBe(AnalysisStatus.COMPLETED);
    expect(completedBody.completedAt).toBeTruthy();

    const releasedLot = await prisma.rawMaterial.findUnique({
      where: { id: rawMaterialId },
      select: { analysisStatus: true, coaStatus: true, releaseStatus: true },
    });
    expect(releasedLot).toEqual({
      analysisStatus: AnalysisStatus.COMPLETED,
      coaStatus: CoaStatus.APPROVED,
      releaseStatus: MaterialReleaseStatus.AVAILABLE,
    });
  });

  it('preserves approval for document-number edits and revokes it for date changes', async () => {
    const documentNumberUpdate = await request(app.getHttpServer())
      .put(`/raw-materials/${rawMaterialId}/coa/${coaId}`)
      .set('Cookie', authCookie)
      .send({ documentNo: `COA-REVISION-${suffix}` })
      .expect(200);
    expect(documentNumberUpdate.body).toMatchObject({
      documentNo: `COA-REVISION-${suffix}`,
      status: CoaStatus.APPROVED,
    });

    const stillReleased = await prisma.rawMaterial.findUnique({
      where: { id: rawMaterialId },
      select: { coaStatus: true, releaseStatus: true },
    });
    expect(stillReleased).toEqual({
      coaStatus: CoaStatus.APPROVED,
      releaseStatus: MaterialReleaseStatus.AVAILABLE,
    });

    const dateRevision = await request(app.getHttpServer())
      .put(`/raw-materials/${rawMaterialId}/coa/${coaId}`)
      .set('Cookie', authCookie)
      .send({ expiryDate: '2030-01-01' })
      .expect(200);
    expect(dateRevision.body).toMatchObject({ status: CoaStatus.PENDING });

    const quarantinedLot = await prisma.rawMaterial.findUnique({
      where: { id: rawMaterialId },
      select: { coaStatus: true, releaseStatus: true },
    });
    expect(quarantinedLot).toEqual({
      coaStatus: CoaStatus.PENDING,
      releaseStatus: MaterialReleaseStatus.QUARANTINE,
    });

    await request(app.getHttpServer())
      .put(`/raw-materials/${rawMaterialId}/coa/${coaId}`)
      .set('Cookie', authCookie)
      .send({ issueDate: '2031-01-01', expiryDate: '2030-01-01' })
      .expect(400);

    const unchangedDates = await prisma.coaDocument.findUnique({
      where: { id: coaId },
      select: { issueDate: true, expiryDate: true, status: true },
    });
    expect(unchangedDates).toEqual({
      issueDate: null,
      expiryDate: new Date('2030-01-01T00:00:00.000Z'),
      status: CoaStatus.PENDING,
    });
  });

  it('stores, replaces, and downloads COA files with safe headers', async () => {
    const upload = await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/coa/${coaId}/file`)
      .set('Cookie', authCookie)
      .attach('file', PDF_CONTENT, {
        filename: 'certificate.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const uploadBody = upload.body as { fileUrl: string; status: CoaStatus };
    expect(uploadBody.fileUrl).toMatch(/^local:[0-9a-f-]+\.pdf$/i);
    expect(uploadBody.status).toBe(CoaStatus.PENDING);
    const previousFilePath = join(
      uploadDirectory,
      uploadBody.fileUrl.slice('local:'.length),
    );
    await expect(readFile(previousFilePath)).resolves.toEqual(PDF_CONTENT);

    const replacementContent = Buffer.from(
      '%PDF-1.7\nAtlas replacement COA E2E fixture\n%%EOF\n',
    );
    const replacement = await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/coa/${coaId}/file`)
      .set('Cookie', authCookie)
      .attach('file', replacementContent, {
        filename: 'replacement.pdf',
        contentType: 'application/octet-stream',
      })
      .expect(201);

    const replacementBody = replacement.body as {
      fileUrl: string;
      status: CoaStatus;
    };
    expect(replacementBody.fileUrl).not.toBe(uploadBody.fileUrl);
    expect(replacementBody.status).toBe(CoaStatus.PENDING);
    await expect(readFile(previousFilePath)).rejects.toMatchObject({
      code: 'ENOENT',
    });

    const download = await request(app.getHttpServer())
      .get(`/raw-materials/${rawMaterialId}/coa/${coaId}/file`)
      .set('Cookie', authCookie)
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        response.on('end', () => callback(null, Buffer.concat(chunks)));
        response.on('error', (error: Error) => callback(error, null));
      })
      .expect(200);

    expect(Buffer.isBuffer(download.body)).toBe(true);
    expect(download.body).toEqual(replacementContent);
    expect(download.headers['content-type']).toMatch(
      /^application\/octet-stream/,
    );
    expect(download.headers['cache-control']).toContain('no-store');
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect(download.headers['content-disposition']).toContain(
      'filename="COA test_lot.pdf"',
    );
  });

  it('reserves and releases fractional stock without exceeding the total', async () => {
    const fractionalRawMaterial = await prisma.rawMaterial.create({
      data: {
        lotNo: `FRACTIONAL-E2E-${suffix}`,
        name: 'Fractional E2E Material',
        supplier: 'E2E Fixture Supplier',
        warehouse: 'E2E Fixture Warehouse',
        quantity: 0.3,
        remaining: 0.3,
        reserved: 0,
        unit: 'kg',
        coaStatus: CoaStatus.APPROVED,
        analysisStatus: AnalysisStatus.COMPLETED,
        releaseStatus: MaterialReleaseStatus.AVAILABLE,
      },
      select: { id: true },
    });
    fractionalRawMaterialId = fractionalRawMaterial.id;

    await prisma.coaDocument.create({
      data: {
        rawMaterialId: fractionalRawMaterialId,
        documentName: 'Fractional stock E2E COA',
        status: CoaStatus.APPROVED,
      },
    });

    const reservation = await request(app.getHttpServer())
      .post(`/raw-materials/${fractionalRawMaterialId}/stock-movements`)
      .set('Cookie', authCookie)
      .send({
        idempotencyKey: '00000000-0000-4000-8000-000000000101',
        type: StockMovementType.RESERVATION,
        quantity: 0.2,
        unit: 'kg',
        reason: 'Fractional precision E2E check',
      })
      .expect(201);

    const retriedReservation = await request(app.getHttpServer())
      .post(`/raw-materials/${fractionalRawMaterialId}/stock-movements`)
      .set('Cookie', authCookie)
      .send({
        idempotencyKey: '00000000-0000-4000-8000-000000000101',
        type: StockMovementType.RESERVATION,
        quantity: 0.2,
        unit: 'kg',
        reason: 'Fractional precision E2E check',
      })
      .expect(201);

    const reservationId = (reservation.body as { id: string }).id;
    const retriedReservationId = (retriedReservation.body as { id: string }).id;
    expect(retriedReservationId).toBe(reservationId);

    expect((reservation.body as { notes: string }).notes).toContain(
      '-> total 0.3 kg, available 0.1 kg, reserved 0.2 kg.',
    );
    await expect(
      prisma.rawMaterial.findUnique({
        where: { id: fractionalRawMaterialId },
        select: { quantity: true, remaining: true, reserved: true },
      }),
    ).resolves.toEqual({ quantity: 0.3, remaining: 0.1, reserved: 0.2 });

    await request(app.getHttpServer())
      .post(`/raw-materials/${fractionalRawMaterialId}/stock-movements`)
      .set('Cookie', authCookie)
      .send({
        idempotencyKey: '00000000-0000-4000-8000-000000000102',
        type: StockMovementType.RELEASE,
        quantity: 0.2,
        unit: 'kg',
        reason: 'Fractional precision E2E release',
      })
      .expect(201);

    await expect(
      prisma.rawMaterial.findUnique({
        where: { id: fractionalRawMaterialId },
        select: { quantity: true, remaining: true, reserved: true },
      }),
    ).resolves.toEqual({ quantity: 0.3, remaining: 0.3, reserved: 0 });
  });

  it('consumes approved material once and completes a production batch through the API', async () => {
    const productionRawMaterial = await prisma.rawMaterial.create({
      data: {
        lotNo: `PRODUCTION-E2E-${suffix}`,
        name: 'E2E Production Material',
        supplier: 'E2E Fixture Supplier',
        warehouse: 'E2E Fixture Warehouse',
        quantity: 5,
        remaining: 5,
        reserved: 0,
        unit: 'kg',
        coaStatus: CoaStatus.APPROVED,
        analysisStatus: AnalysisStatus.COMPLETED,
        releaseStatus: MaterialReleaseStatus.AVAILABLE,
      },
      select: { id: true },
    });
    productionRawMaterialId = productionRawMaterial.id;
    await prisma.coaDocument.create({
      data: {
        rawMaterialId: productionRawMaterialId,
        documentName: 'E2E Production COA',
        status: CoaStatus.APPROVED,
        expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    const batchResponse = await request(app.getHttpServer())
      .post('/production-batches')
      .set('Cookie', authCookie)
      .send({
        batchNo: `PRODUCTION-E2E-${suffix}`,
        productName: 'E2E Finished Product',
        plannedQuantity: 2,
        unit: 'kg',
      })
      .expect(201);
    const batch = batchResponse.body as {
      id: string;
      batchNo: string;
      status: ProductionBatchStatus;
    };
    productionBatchId = batch.id;
    const batchNo = batch.batchNo;
    expect(batch.status).toBe(ProductionBatchStatus.PLANNED);

    const materialResponse = await request(app.getHttpServer())
      .post(`/production-batches/${productionBatchId}/materials`)
      .set('Cookie', authCookie)
      .send({
        rawMaterialId: productionRawMaterialId,
        quantityUsed: 1.25,
        unit: 'kg',
      })
      .expect(201);
    const material = materialResponse.body as {
      stock: {
        previousRemaining: number;
        used: number;
        newRemaining: number;
      };
    };
    expect(material.stock).toEqual({
      previousRemaining: 5,
      used: 1.25,
      newRemaining: 3.75,
    });

    await expect(
      prisma.rawMaterial.findUnique({
        where: { id: productionRawMaterialId },
        select: { quantity: true, remaining: true, reserved: true },
      }),
    ).resolves.toEqual({ quantity: 5, remaining: 3.75, reserved: 0 });

    await request(app.getHttpServer())
      .post(`/production-batches/${productionBatchId}/materials`)
      .set('Cookie', authCookie)
      .send({
        rawMaterialId: productionRawMaterialId,
        quantityUsed: 1,
        unit: 'kg',
      })
      .expect(400);
    await expect(
      prisma.stockMovement.count({
        where: {
          rawMaterialId: productionRawMaterialId,
          referenceNo: batchNo,
          type: StockMovementType.OUT,
        },
      }),
    ).resolves.toBe(1);

    await request(app.getHttpServer())
      .put(`/production-batches/${productionBatchId}/status`)
      .set('Cookie', authCookie)
      .send({ status: ProductionBatchStatus.IN_PROGRESS })
      .expect(200);
    const completed = await request(app.getHttpServer())
      .put(`/production-batches/${productionBatchId}/status`)
      .set('Cookie', authCookie)
      .send({ status: ProductionBatchStatus.COMPLETED, actualQuantity: 2.2 })
      .expect(200);
    const completedBatch = completed.body as {
      status: ProductionBatchStatus;
      actualQuantity: number;
      startedAt: string | null;
      completedAt: string | null;
    };
    expect(completedBatch).toMatchObject({
      status: ProductionBatchStatus.COMPLETED,
      actualQuantity: 2.2,
    });
    expect(completedBatch.startedAt).toBeTruthy();
    expect(completedBatch.completedAt).toBeTruthy();

    await request(app.getHttpServer())
      .post(`/production-batches/${productionBatchId}/materials`)
      .set('Cookie', authCookie)
      .send({
        rawMaterialId: productionRawMaterialId,
        quantityUsed: 1,
        unit: 'kg',
      })
      .expect(400);
    await request(app.getHttpServer())
      .put(`/production-batches/${productionBatchId}/status`)
      .set('Cookie', authCookie)
      .send({ status: ProductionBatchStatus.COMPLETED, actualQuantity: 2.3 })
      .expect(409);
  });

  it('refuses production use without an approved current COA and completed analysis', async () => {
    const validExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const scenarios: Array<{
      key: string;
      coaStatus: CoaStatus;
      analysisStatus: AnalysisStatus;
      releaseStatus: MaterialReleaseStatus;
      coa?: { status: CoaStatus; expiryDate: Date };
      expectedMessage: string;
    }> = [
      {
        key: 'NO-COA',
        coaStatus: CoaStatus.PENDING,
        analysisStatus: AnalysisStatus.COMPLETED,
        releaseStatus: MaterialReleaseStatus.QUARANTINE,
        expectedMessage: 'has no COA document',
      },
      {
        key: 'PENDING-COA',
        coaStatus: CoaStatus.PENDING,
        analysisStatus: AnalysisStatus.COMPLETED,
        releaseStatus: MaterialReleaseStatus.QUARANTINE,
        coa: { status: CoaStatus.PENDING, expiryDate: validExpiry },
        expectedMessage: 'latest COA is not approved',
      },
      {
        key: 'EXPIRED-COA',
        coaStatus: CoaStatus.APPROVED,
        analysisStatus: AnalysisStatus.COMPLETED,
        releaseStatus: MaterialReleaseStatus.QUARANTINE,
        coa: {
          status: CoaStatus.APPROVED,
          expiryDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
        expectedMessage: 'COA has expired',
      },
      {
        key: 'INCOMPLETE-ANALYSIS',
        coaStatus: CoaStatus.APPROVED,
        analysisStatus: AnalysisStatus.IN_PROGRESS,
        releaseStatus: MaterialReleaseStatus.QUARANTINE,
        coa: { status: CoaStatus.APPROVED, expiryDate: validExpiry },
        expectedMessage: 'analysis is not complete',
      },
    ];

    const materialCases: Array<{
      scenario: (typeof scenarios)[number];
      rawMaterialId: string;
    }> = [];
    for (const scenario of scenarios) {
      const rawMaterial = await prisma.rawMaterial.create({
        data: {
          lotNo: `PRODUCTION-GUARD-${scenario.key}-${suffix}`,
          name: `E2E ${scenario.key} Material`,
          supplier: 'E2E Fixture Supplier',
          warehouse: 'E2E Fixture Warehouse',
          quantity: 2,
          remaining: 2,
          reserved: 0,
          unit: 'kg',
          coaStatus: scenario.coaStatus,
          analysisStatus: scenario.analysisStatus,
          releaseStatus: scenario.releaseStatus,
        },
        select: { id: true },
      });
      productionGuardRawMaterialIds.push(rawMaterial.id);
      materialCases.push({ scenario, rawMaterialId: rawMaterial.id });

      await prisma.labAnalysis.create({
        data: {
          rawMaterialId: rawMaterial.id,
          analysisNo: `PRODUCTION-GUARD-${scenario.key}-${suffix}`,
          status: scenario.analysisStatus,
          completedAt:
            scenario.analysisStatus === AnalysisStatus.COMPLETED
              ? new Date()
              : null,
        },
      });
      if (scenario.coa) {
        await prisma.coaDocument.create({
          data: {
            rawMaterialId: rawMaterial.id,
            documentName: `E2E ${scenario.key} COA`,
            status: scenario.coa.status,
            expiryDate: scenario.coa.expiryDate,
          },
        });
      }
    }

    const batchResponse = await request(app.getHttpServer())
      .post('/production-batches')
      .set('Cookie', authCookie)
      .send({
        batchNo: `PRODUCTION-GUARD-${suffix}`,
        productName: 'E2E Guarded Production',
        plannedQuantity: 1,
        unit: 'kg',
      })
      .expect(201);
    const guardedBatchId = (batchResponse.body as { id: string }).id;
    productionGuardBatchIds.push(guardedBatchId);

    for (const { scenario, rawMaterialId } of materialCases) {
      const response = await request(app.getHttpServer())
        .post(`/production-batches/${guardedBatchId}/materials`)
        .set('Cookie', authCookie)
        .send({
          rawMaterialId,
          quantityUsed: 1,
          unit: 'kg',
        })
        .expect(400);
      expect((response.body as { message: string }).message).toContain(
        scenario.expectedMessage,
      );
    }

    for (const { rawMaterialId } of materialCases) {
      await expect(
        prisma.rawMaterial.findUnique({
          where: { id: rawMaterialId },
          select: { quantity: true, remaining: true, reserved: true },
        }),
      ).resolves.toEqual({ quantity: 2, remaining: 2, reserved: 0 });
      await expect(
        prisma.stockMovement.count({ where: { rawMaterialId } }),
      ).resolves.toBe(0);
    }
    await expect(
      prisma.productionBatchMaterial.count({
        where: { productionBatchId: guardedBatchId },
      }),
    ).resolves.toBe(0);
  });
});

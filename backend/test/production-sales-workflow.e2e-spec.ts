import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import {
  AnalysisStatus,
  CoaStatus,
  FinishedProductStatus,
  ProductionBatchStatus,
  PurchaseInvoiceStatus,
  SalesInvoiceStatus,
  StockMovementType,
  UserRole,
} from '../src/generated/prisma/client.js';
import { AppModule } from '../src/app.module.js';
import { AUTH_COOKIE_NAME } from '../src/auth/auth-cookie.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { DEFAULT_FACTORY_ID } from '../src/factory/factory.constants.js';
import { assertE2eDatabaseUrl } from './e2e-database.js';

type App = Parameters<typeof request>[0];

const TEST_JWT_SECRET = 'atlas-v2-full-workflow-e2e-jwt-secret-value';
const PDF_CONTENT = Buffer.from(
  '%PDF-1.7\nAtlas workflow E2E fixture\n%%EOF\n',
);

function cookieHeader(response: request.Response): string[] {
  const raw = response.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

describe('purchase-to-production-to-sales workflow (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let adminCookie: string[];
  let adminId: string;
  let rawMaterialId: string;
  let purchaseInvoiceId: string;
  let batchId: string;
  let finishedLotId: string;
  let salesInvoiceId: string;
  let salesInvoiceLineId: string;
  let coaUploadDirectory: string;
  let purchaseUploadDirectory: string;

  const suffix = `${Date.now()}-${randomUUID()}`;
  const email = `workflow-e2e-${suffix}@atlas.test`;
  const password = 'workflow-e2e-password-not-for-production';
  const previousEnvironment = {
    JWT_SECRET: process.env.JWT_SECRET,
    COA_UPLOAD_DIR: process.env.COA_UPLOAD_DIR,
    PURCHASE_INVOICE_UPLOAD_DIR: process.env.PURCHASE_INVOICE_UPLOAD_DIR,
  };

  beforeAll(async () => {
    assertE2eDatabaseUrl();
    if (process.env.ATLAS_E2E_DISPOSABLE !== 'true') {
      throw new Error(
        'The full workflow E2E requires the disposable PostgreSQL runner.',
      );
    }
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    coaUploadDirectory = await mkdtemp(join(tmpdir(), 'atlas-workflow-coa-'));
    purchaseUploadDirectory = await mkdtemp(
      join(tmpdir(), 'atlas-workflow-purchase-'),
    );
    process.env.COA_UPLOAD_DIR = coaUploadDirectory;
    process.env.PURCHASE_INVOICE_UPLOAD_DIR = purchaseUploadDirectory;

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
      throw new Error('Workflow E2E refused a database other than atlas_e2e.');
    }

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
    });
    const admin = await prisma.user.create({
      data: {
        email,
        passwordHash,
        name: 'Atlas Workflow E2E Admin',
        role: UserRole.ADMIN,
        factoryMemberships: {
          create: { factoryId: DEFAULT_FACTORY_ID, role: UserRole.ADMIN },
        },
      },
      select: { id: true },
    });
    adminId = admin.id;

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    adminCookie = cookieHeader(login);
    if (
      !adminCookie.some((cookie) => cookie.startsWith(`${AUTH_COOKIE_NAME}=`))
    ) {
      throw new Error('Workflow E2E login did not issue an auth cookie.');
    }
  });

  afterAll(async () => {
    try {
      if (app) await app.close();
    } finally {
      try {
        if (coaUploadDirectory) {
          await rm(coaUploadDirectory, { recursive: true, force: true });
        }
      } finally {
        try {
          if (purchaseUploadDirectory) {
            await rm(purchaseUploadDirectory, {
              recursive: true,
              force: true,
            });
          }
        } finally {
          for (const [key, value] of Object.entries(previousEnvironment)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
          }
        }
      }
    }
  });

  it('reconciles a purchased lot through quality, production, sale, and return', async () => {
    const lotNo = `WORKFLOW-E2E-${suffix}`;
    const supplier = `Workflow Supplier ${suffix}`;
    const purchaseNo = `BUY-${suffix}`;

    const materialResponse = await request(app.getHttpServer())
      .post('/raw-materials')
      .set('Cookie', adminCookie)
      .send({
        lotNo,
        name: 'Workflow E2E Raw Material',
        supplier,
        warehouse: 'E2E Warehouse',
        quantity: 0,
        remaining: 0,
        unit: 'kg',
      })
      .expect(201);
    rawMaterialId = (materialResponse.body as { id: string }).id;

    const purchaseResponse = await request(app.getHttpServer())
      .post('/purchase-invoices')
      .set('Cookie', adminCookie)
      .send({
        supplier,
        invoiceNo: purchaseNo,
        invoiceDate: new Date().toISOString().slice(0, 10),
        currency: 'TRY',
        additionalCosts: 12.5,
        lines: [
          {
            rawMaterialId,
            quantity: 100,
            unit: 'kg',
            unitPrice: 10,
            taxRate: 20,
          },
        ],
      })
      .expect(201);
    purchaseInvoiceId = (purchaseResponse.body as { id: string }).id;
    expect(purchaseResponse.body).toMatchObject({
      supplier,
      invoiceNo: purchaseNo,
      currency: 'TRY',
      netTotal: '1000',
      taxTotal: '200',
      additionalCosts: '12.5',
      grandTotal: '1212.5',
    });

    await request(app.getHttpServer())
      .post(`/purchase-invoices/${purchaseInvoiceId}/file`)
      .set('Cookie', adminCookie)
      .attach('file', PDF_CONTENT, {
        filename: `supplier-${suffix}.pdf`,
        contentType: 'application/pdf',
      })
      .expect(201);

    const purchasePostingKey = randomUUID();
    const postedPurchase = await request(app.getHttpServer())
      .post(`/purchase-invoices/${purchaseInvoiceId}/post`)
      .set('Cookie', adminCookie)
      .send({ idempotencyKey: purchasePostingKey })
      .expect(201);
    expect(postedPurchase.body).toMatchObject({
      id: purchaseInvoiceId,
      status: PurchaseInvoiceStatus.POSTED,
      postingKey: purchasePostingKey,
    });
    await request(app.getHttpServer())
      .post(`/purchase-invoices/${purchaseInvoiceId}/post`)
      .set('Cookie', adminCookie)
      .send({ idempotencyKey: purchasePostingKey })
      .expect(201);

    const purchasedMaterial = await prisma.rawMaterial.findUniqueOrThrow({
      where: { id: rawMaterialId },
      select: { quantity: true, remaining: true, reserved: true },
    });
    expect(purchasedMaterial).toEqual({
      quantity: 100,
      remaining: 100,
      reserved: 0,
    });
    await expect(
      prisma.stockMovement.count({
        where: { rawMaterialId, type: StockMovementType.IN },
      }),
    ).resolves.toBe(1);
    const purchaseLine = await prisma.purchaseInvoiceLine.findFirstOrThrow({
      where: { purchaseInvoiceId, rawMaterialId },
      select: { rawMaterialId: true, stockMovementId: true },
    });
    expect(purchaseLine.rawMaterialId).toBe(rawMaterialId);
    expect(purchaseLine.stockMovementId).toBeTruthy();

    const coaResponse = await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/coa`)
      .set('Cookie', adminCookie)
      .send({
        documentName: 'Workflow E2E Certificate',
        documentNo: `COA-${suffix}`,
        issueDate: new Date().toISOString().slice(0, 10),
        expiryDate: new Date(Date.now() + 30 * 86400000)
          .toISOString()
          .slice(0, 10),
      })
      .expect(201);
    const coaId = (coaResponse.body as { id: string }).id;
    await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/coa/${coaId}/file`)
      .set('Cookie', adminCookie)
      .attach('file', PDF_CONTENT, {
        filename: `coa-${suffix}.pdf`,
        contentType: 'application/pdf',
      })
      .expect(201);
    await request(app.getHttpServer())
      .put(`/raw-materials/${rawMaterialId}/coa/${coaId}/status`)
      .set('Cookie', adminCookie)
      .send({ status: CoaStatus.APPROVED })
      .expect(200);

    const analysisResponse = await request(app.getHttpServer())
      .post(`/raw-materials/${rawMaterialId}/analysis`)
      .set('Cookie', adminCookie)
      .send({
        analysisNo: `LAB-${suffix}`,
        laboratory: 'E2E Quality Lab',
        analyst: 'E2E Analyst',
        analysisDate: new Date().toISOString().slice(0, 10),
        resultSummary: 'All acceptance parameters passed.',
        results: { moisture: 1.2, purity: 99.1 },
      })
      .expect(201);
    const analysisId = (analysisResponse.body as { id: string }).id;
    await request(app.getHttpServer())
      .put(`/raw-materials/${rawMaterialId}/analysis/${analysisId}/status`)
      .set('Cookie', adminCookie)
      .send({ status: AnalysisStatus.COMPLETED })
      .expect(200);

    const releasedMaterial = await request(app.getHttpServer())
      .get(`/raw-materials/${rawMaterialId}`)
      .set('Cookie', adminCookie)
      .expect(200);
    expect(releasedMaterial.body).toMatchObject({
      id: rawMaterialId,
      coaStatus: CoaStatus.APPROVED,
      analysisStatus: AnalysisStatus.COMPLETED,
      releaseStatus: 'AVAILABLE',
      remaining: 100,
    });

    const batchResponse = await request(app.getHttpServer())
      .post('/production-batches')
      .set('Cookie', adminCookie)
      .send({
        batchNo: `BATCH-${suffix}`,
        productName: 'Workflow E2E Finished Product',
        plannedQuantity: 60,
        unit: 'kg',
      })
      .expect(201);
    batchId = (batchResponse.body as { id: string }).id;

    await request(app.getHttpServer())
      .post(`/production-batches/${batchId}/materials`)
      .set('Cookie', adminCookie)
      .send({ rawMaterialId, quantityUsed: 30, unit: 'kg' })
      .expect(201);
    await request(app.getHttpServer())
      .put(`/production-batches/${batchId}/status`)
      .set('Cookie', adminCookie)
      .send({ status: ProductionBatchStatus.IN_PROGRESS })
      .expect(200);

    const stageResponse = await request(app.getHttpServer())
      .post(`/production-batches/${batchId}/stages`)
      .set('Cookie', adminCookie)
      .send({ stageCode: 'BLEND', stageName: 'E2E Blend', targetMinutes: 60 })
      .expect(201);
    const stageId = (stageResponse.body as { id: string }).id;
    await request(app.getHttpServer())
      .post(`/production-batches/${batchId}/stages/${stageId}/start`)
      .set('Cookie', adminCookie)
      .expect(201);
    await new Promise((resolve) => setTimeout(resolve, 25));
    await request(app.getHttpServer())
      .post(`/production-batches/${batchId}/stages/${stageId}/complete`)
      .set('Cookie', adminCookie)
      .send({ note: 'E2E process complete' })
      .expect(201);
    const completedBatchResponse = await request(app.getHttpServer())
      .put(`/production-batches/${batchId}/status`)
      .set('Cookie', adminCookie)
      .send({ status: ProductionBatchStatus.COMPLETED, actualQuantity: 60 })
      .expect(200);
    const completedBatch = completedBatchResponse.body as {
      finishedProductLot: {
        id: string;
        lotNo: string;
        quantityProduced: number;
        unit: string;
        qualityStatus: FinishedProductStatus;
      };
    };
    finishedLotId = completedBatch.finishedProductLot.id;
    expect(completedBatch.finishedProductLot).toMatchObject({
      lotNo: `BATCH-${suffix}`,
      quantityProduced: 60,
      unit: 'kg',
      qualityStatus: FinishedProductStatus.QUARANTINE,
    });

    const costResponse = await request(app.getHttpServer())
      .get(`/production-batches/${batchId}/cost`)
      .set('Cookie', adminCookie)
      .expect(200);
    const cost = costResponse.body as {
      materials: Array<Record<string, unknown>>;
    };
    expect(cost.materials[0]).toMatchObject({
      costStatus: 'COSTED',
      unitCost: '10.125',
      totalCost: '303.75',
      currency: 'TRY',
      sourceCount: 1,
    });

    const secondBatchResponse = await request(app.getHttpServer())
      .post('/production-batches')
      .set('Cookie', adminCookie)
      .send({
        batchNo: `BATCH-OVERHEAD-${suffix}`,
        productName: 'Workflow E2E Shared Cost Product',
        plannedQuantity: 20,
        unit: 'kg',
      })
      .expect(201);
    const secondBatchId = (secondBatchResponse.body as { id: string }).id;
    await request(app.getHttpServer())
      .put(`/production-batches/${secondBatchId}/status`)
      .set('Cookie', adminCookie)
      .send({ status: ProductionBatchStatus.IN_PROGRESS })
      .expect(200);
    const secondStageResponse = await request(app.getHttpServer())
      .post(`/production-batches/${secondBatchId}/stages`)
      .set('Cookie', adminCookie)
      .send({
        stageCode: 'PACK',
        stageName: 'E2E Package',
        targetMinutes: 30,
      })
      .expect(201);
    const secondStageId = (secondStageResponse.body as { id: string }).id;
    await request(app.getHttpServer())
      .post(
        `/production-batches/${secondBatchId}/stages/${secondStageId}/start`,
      )
      .set('Cookie', adminCookie)
      .expect(201);
    await new Promise((resolve) => setTimeout(resolve, 25));
    await request(app.getHttpServer())
      .post(
        `/production-batches/${secondBatchId}/stages/${secondStageId}/complete`,
      )
      .set('Cookie', adminCookie)
      .send({ note: 'E2E packaging complete' })
      .expect(201);
    await request(app.getHttpServer())
      .put(`/production-batches/${secondBatchId}/status`)
      .set('Cookie', adminCookie)
      .send({
        status: ProductionBatchStatus.COMPLETED,
        actualQuantity: 20,
      })
      .expect(200);

    const overheadRequest = {
      idempotencyKey: randomUUID(),
      productionBatchIds: [batchId, secondBatchId],
      sourceReference: `SHARED-POWER-${suffix}`,
      amount: 100,
      currency: 'TRY',
      note: 'E2E shared power overhead allocated by active production time',
    };
    const overheadResponse = await request(app.getHttpServer())
      .post('/production-batches/cost/overhead-allocations')
      .set('Cookie', adminCookie)
      .send(overheadRequest)
      .expect(201);
    const overhead = overheadResponse.body as {
      id: string;
      currency: string;
      totalAmount: string;
      allocations: Array<{
        productionBatchId: string;
        durationMinutes: number;
        amount: string;
      }>;
    };
    expect(overhead).toMatchObject({
      id: overheadRequest.idempotencyKey,
      currency: 'TRY',
      totalAmount: '100.00',
    });
    expect(overhead.allocations).toHaveLength(2);
    expect(overhead.allocations.every((line) => line.durationMinutes > 0)).toBe(
      true,
    );
    expect(
      overhead.allocations.reduce((sum, line) => sum + Number(line.amount), 0),
    ).toBe(100);

    const duplicateOverhead = await request(app.getHttpServer())
      .post('/production-batches/cost/overhead-allocations')
      .set('Cookie', adminCookie)
      .send(overheadRequest)
      .expect(201);
    expect((duplicateOverhead.body as { id: string }).id).toBe(overhead.id);
    await request(app.getHttpServer())
      .post('/production-batches/cost/overhead-allocations')
      .set('Cookie', adminCookie)
      .send({
        ...overheadRequest,
        idempotencyKey: randomUUID(),
        currency: 'USD',
      })
      .expect(409);

    for (const allocatedBatchId of [batchId, secondBatchId]) {
      const allocatedCost = await request(app.getHttpServer())
        .get(`/production-batches/${allocatedBatchId}/cost`)
        .set('Cookie', adminCookie)
        .expect(200);
      const allocatedExpenses = (
        allocatedCost.body as {
          expenses: Array<{
            category: string;
            sourceReference: string;
            currency: string;
          }>;
        }
      ).expenses;
      expect(allocatedExpenses).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            category: 'OVERHEAD',
            sourceReference: overheadRequest.sourceReference,
            currency: 'TRY',
          }),
        ]),
      );
    }

    await request(app.getHttpServer())
      .post(
        `/production-batches/${batchId}/finished-product-lot/quality-decision`,
      )
      .set('Cookie', adminCookie)
      .send({
        qualityStatus: FinishedProductStatus.AVAILABLE,
        note: 'Final quality inspection passed.',
      })
      .expect(201);
    await expect(
      prisma.finishedProductStockMovement.findMany({
        where: { lotId: finishedLotId },
        select: {
          movementType: true,
          quantity: true,
          balanceBefore: true,
          balanceAfter: true,
        },
      }),
    ).resolves.toEqual([
      {
        movementType: 'QUALITY_RELEASE',
        quantity: 60,
        balanceBefore: 0,
        balanceAfter: 60,
      },
    ]);

    const salesInvoiceResponse = await request(app.getHttpServer())
      .post('/sales-invoices')
      .set('Cookie', adminCookie)
      .send({
        invoiceNo: `SALE-${suffix}`,
        customerName: 'Workflow E2E Customer',
        customerTaxId: '1234567890',
        customerEmail: 'workflow-customer@example.test',
        invoiceDate: new Date().toISOString(),
        currency: 'TRY',
        lines: [
          {
            finishedProductLotId: finishedLotId,
            quantity: 30,
            unit: 'kg',
            unitPrice: 30,
            taxRate: 20,
          },
        ],
      })
      .expect(201);
    const salesInvoice = salesInvoiceResponse.body as {
      id: string;
      status: SalesInvoiceStatus;
      netTotal: string;
      taxTotal: string;
      grandTotal: string;
      lines: Array<{ id: string }>;
    };
    salesInvoiceId = salesInvoice.id;
    const firstSalesLine = salesInvoice.lines[0];
    if (!firstSalesLine) throw new Error('The E2E sales line is missing.');
    salesInvoiceLineId = firstSalesLine.id;
    expect(salesInvoice).toMatchObject({
      status: SalesInvoiceStatus.DRAFT,
      netTotal: '900',
      taxTotal: '180',
      grandTotal: '1080',
    });

    const salePostingKey = randomUUID();
    await request(app.getHttpServer())
      .post(`/sales-invoices/${salesInvoiceId}/post`)
      .set('Cookie', adminCookie)
      .send({ idempotencyKey: salePostingKey })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/sales-invoices/${salesInvoiceId}/post`)
      .set('Cookie', adminCookie)
      .send({ idempotencyKey: salePostingKey })
      .expect(201);

    const insufficientInvoice = await request(app.getHttpServer())
      .post('/sales-invoices')
      .set('Cookie', adminCookie)
      .send({
        invoiceNo: `SALE-OVER-${suffix}`,
        customerName: 'Workflow E2E Customer',
        invoiceDate: new Date().toISOString(),
        lines: [
          {
            finishedProductLotId: finishedLotId,
            quantity: 31,
            unit: 'kg',
            unitPrice: 30,
            taxRate: 20,
          },
        ],
      })
      .expect(201);
    const insufficientInvoiceId = (insufficientInvoice.body as { id: string })
      .id;
    await request(app.getHttpServer())
      .post(`/sales-invoices/${insufficientInvoiceId}/post`)
      .set('Cookie', adminCookie)
      .send({ idempotencyKey: randomUUID() })
      .expect(409);

    const returned = await request(app.getHttpServer())
      .post(`/sales-invoices/${salesInvoiceId}/returns`)
      .set('Cookie', adminCookie)
      .send({
        idempotencyKey: randomUUID(),
        note: 'E2E partial customer return',
        lines: [{ salesInvoiceLineId, quantity: 10 }],
      })
      .expect(201);
    const returnRequest = returned.body as {
      id: string;
      grandTotal: string;
      idempotencyKey: string;
    };
    expect(returnRequest.grandTotal).toBe('360');

    const duplicateReturn = await request(app.getHttpServer())
      .post(`/sales-invoices/${salesInvoiceId}/returns`)
      .set('Cookie', adminCookie)
      .send({
        idempotencyKey: returnRequest.idempotencyKey,
        note: 'E2E partial customer return',
        lines: [{ salesInvoiceLineId, quantity: 10 }],
      })
      .expect(201);
    const duplicateReturnBody = duplicateReturn.body as { id: string };
    expect(duplicateReturnBody.id).toBe(returnRequest.id);

    await request(app.getHttpServer())
      .post(`/sales-invoices/${salesInvoiceId}/returns`)
      .set('Cookie', adminCookie)
      .send({
        idempotencyKey: randomUUID(),
        note: 'E2E over-return must be rejected',
        lines: [{ salesInvoiceLineId, quantity: 21 }],
      })
      .expect(409);

    const finalLedger = await prisma.finishedProductStockMovement.findMany({
      where: { lotId: finishedLotId },
      orderBy: { ledgerSequence: 'asc' },
      select: {
        movementType: true,
        quantity: true,
        balanceBefore: true,
        balanceAfter: true,
      },
    });
    expect(finalLedger).toEqual([
      {
        movementType: 'QUALITY_RELEASE',
        quantity: 60,
        balanceBefore: 0,
        balanceAfter: 60,
      },
      {
        movementType: 'SALE',
        quantity: 30,
        balanceBefore: 60,
        balanceAfter: 30,
      },
      {
        movementType: 'RETURN',
        quantity: 10,
        balanceBefore: 30,
        balanceAfter: 40,
      },
    ]);

    const postedSales = await request(app.getHttpServer())
      .get(`/sales-invoices/${salesInvoiceId}`)
      .set('Cookie', adminCookie)
      .expect(200);
    const postedSalesBody = postedSales.body as {
      status: SalesInvoiceStatus;
      lines: Array<{
        stockMovement: { movementType: string };
        returnLines: Array<{
          stockMovement: {
            movementType: string;
            quantity: number;
            balanceBefore: number;
            balanceAfter: number;
          };
        }>;
      }>;
    };
    expect(postedSalesBody.status).toBe(SalesInvoiceStatus.POSTED);
    expect(postedSalesBody.lines[0]?.stockMovement.movementType).toBe('SALE');
    expect(postedSalesBody.lines[0]?.returnLines).toHaveLength(1);
    expect(
      postedSalesBody.lines[0]?.returnLines[0]?.stockMovement,
    ).toMatchObject({
      movementType: 'RETURN',
      quantity: 10,
      balanceBefore: 30,
      balanceAfter: 40,
    });

    const finishedTrace = await request(app.getHttpServer())
      .get(`/production-batches/${batchId}`)
      .set('Cookie', adminCookie)
      .expect(200);
    const finishedTraceBody = finishedTrace.body as {
      finishedProductLot: {
        salesInvoiceLines: Array<{
          salesInvoice: {
            id: string;
            invoiceNo: string;
            status: SalesInvoiceStatus;
          };
          returnLines: Array<{ salesReturn: { id: string } }>;
        }>;
      };
    };
    const tracedSale =
      finishedTraceBody.finishedProductLot.salesInvoiceLines.find(
        (line) => line.salesInvoice.id === salesInvoiceId,
      );
    if (!tracedSale)
      throw new Error('The sale is missing from batch traceability.');
    expect(tracedSale.salesInvoice).toMatchObject({
      id: salesInvoiceId,
      invoiceNo: `SALE-${suffix}`,
      status: SalesInvoiceStatus.POSTED,
    });
    expect(tracedSale.returnLines[0]?.salesReturn.id).toBe(returnRequest.id);
    const rawTrace = await request(app.getHttpServer())
      .get(`/raw-materials/${rawMaterialId}/traceability`)
      .set('Cookie', adminCookie)
      .expect(200);
    const rawTraceBody = rawTrace.body as {
      data: Array<{ productionBatch: { id: string } }>;
    };
    expect(rawTraceBody.data[0]?.productionBatch.id).toBe(batchId);

    const auditedEvents = await prisma.auditLog.findMany({
      where: {
        actorId: adminId,
        factoryId: DEFAULT_FACTORY_ID,
        entityType: {
          in: [
            'purchase-invoice',
            'raw-material',
            'coa',
            'analysis',
            'production-batch',
            'production-stage',
            'finished-product-lot',
            'sales-invoice',
            'sales-return',
          ],
        },
      },
      select: {
        entityType: true,
        actorRoleSnapshot: true,
        actorEmailSnapshot: true,
        action: true,
      },
    });
    const auditedTypes = new Set(
      auditedEvents.map((event) => event.entityType),
    );
    for (const expectedType of [
      'purchase-invoice',
      'raw-material',
      'coa',
      'analysis',
      'production-batch',
      'production-stage',
      'finished-product-lot',
      'sales-invoice',
      'sales-return',
    ]) {
      expect(auditedTypes).toContain(expectedType);
    }
    expect(
      auditedEvents.every(
        (event) => event.actorRoleSnapshot === UserRole.ADMIN,
      ),
    ).toBe(true);
    expect(
      auditedEvents.every((event) => event.actorEmailSnapshot === email),
    ).toBe(true);
  });
});

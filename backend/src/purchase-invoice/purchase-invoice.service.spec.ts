import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PurchaseInvoiceService } from './purchase-invoice.service.js';
import { CreatePurchaseInvoiceDto } from './dto/create-purchase-invoice.dto.js';

describe('PurchaseInvoiceService.create', () => {
  const materials = [
    { id: 'lot-1', supplier: 'Acme Chemicals', unit: 'kg' },
    { id: 'lot-2', supplier: 'Acme Chemicals', unit: 'kg' },
  ];
  const prisma = {
    rawMaterial: {
      findMany: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    purchaseInvoice: {
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
  };
  let service: PurchaseInvoiceService;

  const invoice: CreatePurchaseInvoiceDto = {
    supplier: '  Acme   Chemicals ',
    invoiceNo: ' INV-01 ',
    invoiceDate: '2026-11-20',
    currency: 'TRY',
    additionalCosts: 10,
    lines: [
      {
        rawMaterialId: 'lot-1',
        quantity: 3,
        unit: 'kg',
        unitPrice: 10,
        taxRate: 20,
      },
      {
        rawMaterialId: 'lot-2',
        quantity: 1,
        unit: 'kg',
        unitPrice: 20,
        taxRate: 10,
      },
    ],
  };

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.rawMaterial.findMany.mockResolvedValue(materials);
    prisma.purchaseInvoice.create.mockResolvedValue({ id: 'invoice-1' });
    service = new PurchaseInvoiceService(prisma as unknown as PrismaService);
  });

  it('normalizes supplier identity and allocates tax and extra costs to cents', async () => {
    await service.create(invoice, 'factory-1');
    const createArgs = prisma.purchaseInvoice.create.mock.calls[0]?.[0] as {
      data: {
        supplier: string;
        supplierKey: string;
        invoiceNo: string;
        invoiceNoKey: string;
        netTotal: { toFixed: (digits: number) => string };
        taxTotal: { toFixed: (digits: number) => string };
        grandTotal: { toFixed: (digits: number) => string };
        lines: {
          create: Array<{
            netAmount: { toFixed: (digits: number) => string };
            taxAmount: { toFixed: (digits: number) => string };
            allocatedCosts: { toFixed: (digits: number) => string };
          }>;
        };
      };
    };
    const data = createArgs.data;
    expect(data).toMatchObject({
      supplier: 'Acme Chemicals',
      supplierKey: 'ACME CHEMİCALS',
      invoiceNo: 'INV-01',
      invoiceNoKey: 'INV-01',
    });
    expect(data.netTotal.toFixed(2)).toBe('50.00');
    expect(data.taxTotal.toFixed(2)).toBe('8.00');
    expect(data.grandTotal.toFixed(2)).toBe('68.00');
    expect(data.lines.create.map((line) => line.netAmount.toFixed(2))).toEqual([
      '30.00',
      '20.00',
    ]);
    expect(data.lines.create.map((line) => line.taxAmount.toFixed(2))).toEqual([
      '6.00',
      '2.00',
    ]);
    expect(
      data.lines.create.map((line) => line.allocatedCosts.toFixed(2)),
    ).toEqual(['6.00', '4.00']);
  });

  it('rejects duplicate lots instead of silently merging invoice lines', async () => {
    const firstLine = invoice.lines[0];
    if (!firstLine) throw new Error('Test invoice line fixture is missing.');
    const duplicate: CreatePurchaseInvoiceDto = {
      ...invoice,
      lines: [firstLine, firstLine],
    };

    await expect(service.create(duplicate, 'factory-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.purchaseInvoice.create).not.toHaveBeenCalled();
  });

  it('allocates each minor unit exactly once and skips zero-value lines', async () => {
    const lines = [
      {
        rawMaterialId: 'lot-1',
        quantity: 1,
        unit: 'kg',
        unitPrice: 0.01,
        taxRate: 0,
      },
      {
        rawMaterialId: 'lot-2',
        quantity: 1,
        unit: 'kg',
        unitPrice: 0.01,
        taxRate: 0,
      },
      {
        rawMaterialId: 'lot-3',
        quantity: 1,
        unit: 'kg',
        unitPrice: 0.01,
        taxRate: 0,
      },
      {
        rawMaterialId: 'lot-free',
        quantity: 1,
        unit: 'kg',
        unitPrice: 0,
        taxRate: 0,
      },
    ];
    prisma.rawMaterial.findMany.mockResolvedValue(
      lines.map((line) => ({
        id: line.rawMaterialId,
        supplier: 'Acme Chemicals',
        unit: 'kg',
      })),
    );

    await service.create(
      { ...invoice, additionalCosts: 0.01, lines },
      'factory-1',
    );
    const createArgs = prisma.purchaseInvoice.create.mock.calls[0]?.[0] as {
      data: {
        lines: {
          create: Array<{
            allocatedCosts: { toFixed: (digits: number) => string };
          }>;
        };
      };
    };
    expect(
      createArgs.data.lines.create.map((line) =>
        line.allocatedCosts.toFixed(2),
      ),
    ).toEqual(['0.01', '0.00', '0.00', '0.00']);
  });

  it('rejects linking a supplier invoice to another supplier lot', async () => {
    prisma.rawMaterial.findMany.mockResolvedValue([
      { id: 'lot-1', supplier: 'Different Supplier', unit: 'kg' },
      materials[1],
    ]);

    await expect(service.create(invoice, 'factory-1')).rejects.toThrow(
      'Every invoice line must belong to a raw material from the invoice supplier.',
    );
    expect(prisma.purchaseInvoice.create).not.toHaveBeenCalled();
  });

  it('reports duplicate supplier invoice numbers as a conflict', async () => {
    prisma.purchaseInvoice.create.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );

    await expect(service.create(invoice, 'factory-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe('PurchaseInvoiceService.post', () => {
  const invoiceId = 'invoice-1';
  const idempotencyKey = '00000000-0000-4000-8000-000000000010';
  const invoice = {
    id: invoiceId,
    factoryId: 'factory-1',
    supplier: 'Acme Chemicals',
    supplierKey: 'ACME CHEMİCALS',
    invoiceNo: 'INV-01',
    invoiceDate: new Date('2026-11-20T00:00:00.000Z'),
    currency: 'TRY',
    grandTotal: new Prisma.Decimal('68.00'),
    documentFile: 'invoice-document.pdf',
    status: 'DRAFT',
    postingKey: null,
    lines: [
      {
        id: 'line-1',
        rawMaterialId: 'lot-1',
        quantity: 3,
        unit: 'kg',
        netAmount: new Prisma.Decimal('30.00'),
        allocatedCosts: new Prisma.Decimal('6.00'),
        rawMaterial: {
          id: 'lot-1',
          supplier: 'Acme Chemicals',
          unit: 'kg',
          quantity: 10,
          remaining: 8,
          reserved: 2,
          archivedAt: null,
        },
      },
    ],
  };
  const postedInvoice = {
    ...invoice,
    status: 'POSTED',
    postingKey: idempotencyKey,
  };
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    purchaseInvoice: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      update: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    purchaseInvoiceLine: {
      update: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    rawMaterial: {
      updateMany: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    stockMovement: {
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
  };
  const prisma = {
    $transaction:
      jest.fn<
        (
          callback: (client: typeof transaction) => Promise<unknown>,
        ) => Promise<unknown>
      >(),
  };
  let service: PurchaseInvoiceService;

  beforeEach(() => {
    jest.resetAllMocks();
    transaction.$queryRaw.mockResolvedValue([{ id: 'invoice-1' }]);
    transaction.purchaseInvoice.findFirst.mockResolvedValue(invoice);
    transaction.purchaseInvoice.update.mockResolvedValue(postedInvoice);
    transaction.purchaseInvoiceLine.update.mockResolvedValue({ id: 'line-1' });
    transaction.rawMaterial.updateMany.mockResolvedValue({ count: 1 });
    transaction.stockMovement.create.mockResolvedValue({ id: 'movement-1' });
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    );
    service = new PurchaseInvoiceService(prisma as unknown as PrismaService);
  });

  it('posts stock and its immutable movement atomically, then replays safely', async () => {
    transaction.purchaseInvoice.findFirst
      .mockResolvedValueOnce(invoice)
      .mockResolvedValueOnce(postedInvoice);

    await expect(
      service.post(invoiceId, idempotencyKey, 'factory-1'),
    ).resolves.toBe(postedInvoice);
    await expect(
      service.post(invoiceId, idempotencyKey, 'factory-1'),
    ).resolves.toBe(postedInvoice);

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledTimes(1);
    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'lot-1',
        factoryId: 'factory-1',
        archivedAt: null,
        unit: 'kg',
        quantity: 10,
        remaining: 8,
        reserved: 2,
      },
      data: { quantity: 13, remaining: 11 },
    });
    expect(transaction.stockMovement.create).toHaveBeenCalledTimes(1);
    expect(transaction.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        rawMaterialId: 'lot-1',
        type: 'IN',
        quantity: 3,
        unit: 'kg',
        referenceNo: 'INV-01',
        balanceBefore: { total: 10, available: 8, reserved: 2 },
        balanceAfter: { total: 13, available: 11, reserved: 2 },
      }),
    });
    expect(transaction.purchaseInvoiceLine.update).toHaveBeenCalledTimes(1);
    expect(transaction.purchaseInvoice.update).toHaveBeenCalledTimes(1);
  });

  it('requires a stored supplier document before changing inventory', async () => {
    transaction.purchaseInvoice.findFirst.mockResolvedValueOnce({
      ...invoice,
      documentFile: null,
    });

    await expect(
      service.post(invoiceId, idempotencyKey, 'factory-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });
});

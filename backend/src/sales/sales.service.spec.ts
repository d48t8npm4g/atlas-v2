import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  FinishedProductStatus,
  Prisma,
  SalesInvoiceStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SalesService } from './sales.service.js';

describe('SalesService finished product sale and returns', () => {
  const factoryId = 'factory-1';
  const actorId = 'warehouse-user-1';
  const invoiceId = '2ce0f67c-1c87-4c24-9553-08ac6ec183d3';
  const lineId = '4bde574a-23a7-42cc-a9db-210752c54d7d';
  const lotId = '7e08bcd8-3e12-4df4-a8e3-fd71e08a6a28';
  const returnKey = '1e086cb7-540a-4a4d-81fb-66811b2ad754';
  const tx = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    salesInvoice: {
      count: jest.fn<(args: unknown) => Promise<unknown>>(),
      findMany: jest.fn<(args: unknown) => Promise<unknown>>(),
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
      update: jest.fn<(args: unknown) => Promise<unknown>>(),
      findUniqueOrThrow: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    salesInvoiceLine: {
      deleteMany: jest.fn<(args: unknown) => Promise<unknown>>(),
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    salesReturn: {
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      findUniqueOrThrow: jest.fn<(args: unknown) => Promise<unknown>>(),
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    salesReturnLine: {
      aggregate: jest.fn<(args: unknown) => Promise<unknown>>(),
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    finishedProductLot: {
      findMany: jest.fn<(args: unknown) => Promise<unknown>>(),
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    finishedProductStockMovement: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
  };
  const prisma = {
    $transaction:
      jest.fn<
        (callback: (client: typeof tx) => Promise<unknown>) => Promise<unknown>
      >(),
    finishedProductLot: tx.finishedProductLot,
  };
  let service: SalesService;

  beforeEach(() => {
    jest.clearAllMocks();
    tx.$queryRaw.mockResolvedValue([{ id: invoiceId }]);
    tx.finishedProductLot.findFirst.mockResolvedValue({
      id: lotId,
      unit: 'kg',
      qualityStatus: FinishedProductStatus.AVAILABLE,
    });
    tx.finishedProductStockMovement.findFirst.mockResolvedValue({
      balanceAfter: 5,
    });
    tx.salesInvoice.findFirst.mockResolvedValue({
      id: invoiceId,
      status: SalesInvoiceStatus.POSTED,
    });
    tx.salesReturn.findUnique.mockResolvedValue(null);
    tx.salesReturnLine.aggregate.mockResolvedValue({
      _sum: { quantity: null },
    });
    tx.salesInvoiceLine.findFirst.mockResolvedValue({
      id: lineId,
      quantity: 4,
      unit: 'kg',
      unitPrice: new Prisma.Decimal('12.50'),
      taxRate: new Prisma.Decimal('10'),
      finishedProductLotId: lotId,
      finishedProductLot: {
        factoryId,
        unit: 'kg',
        qualityStatus: FinishedProductStatus.AVAILABLE,
      },
    });
    tx.salesReturn.create.mockResolvedValue({ id: 'return-1' });
    tx.salesReturnLine.create.mockResolvedValue({ id: 'return-line-1' });
    tx.salesReturn.findUniqueOrThrow.mockResolvedValue({
      id: 'return-1',
      grandTotal: new Prisma.Decimal('27.50'),
    });
    tx.salesInvoice.findUniqueOrThrow.mockResolvedValue({
      id: invoiceId,
      status: SalesInvoiceStatus.POSTED,
    });
    prisma.$transaction.mockImplementation((callback) => callback(tx));
    service = new SalesService(prisma as unknown as PrismaService);
  });

  it('creates an internal invoice with rounded tax and total amounts', async () => {
    tx.salesInvoice.create.mockResolvedValue({
      id: invoiceId,
      status: SalesInvoiceStatus.DRAFT,
    });

    await service.create(
      {
        invoiceNo: ' S-100 ',
        customerName: ' Example Customer ',
        invoiceDate: '2026-11-26T10:00:00.000Z',
        currency: 'try',
        lines: [
          {
            finishedProductLotId: lotId,
            quantity: 2,
            unit: 'kg',
            unitPrice: 10,
            taxRate: 10,
          },
        ],
      },
      factoryId,
      actorId,
    );

    expect(tx.salesInvoice.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          factoryId,
          invoiceNo: 'S-100',
          invoiceNoKey: 'S-100',
          customerName: 'Example Customer',
          currency: 'TRY',
          createdById: actorId,
          netTotal: new Prisma.Decimal('20.00'),
          taxTotal: new Prisma.Decimal('2.00'),
          grandTotal: new Prisma.Decimal('22.00'),
          lines: {
            create: [
              expect.objectContaining({
                finishedProductLotId: lotId,
                quantity: 2,
                unit: 'kg',
                unitPrice: new Prisma.Decimal('10.0000'),
                taxRate: new Prisma.Decimal('10.000'),
                netAmount: new Prisma.Decimal('20.00'),
                taxAmount: new Prisma.Decimal('2.00'),
              }),
            ],
          },
        }),
      }),
    );
  });

  it('posts once and records a lot-specific stock deduction', async () => {
    tx.salesInvoice.findFirst.mockResolvedValue({
      id: invoiceId,
      invoiceNo: 'S-100',
      status: SalesInvoiceStatus.DRAFT,
      lines: [
        {
          id: lineId,
          finishedProductLotId: lotId,
          quantity: 2,
          unit: 'kg',
          finishedProductLot: {
            id: lotId,
            unit: 'kg',
            factoryId,
            qualityStatus: FinishedProductStatus.AVAILABLE,
          },
        },
      ],
    });

    await service.post(invoiceId, returnKey, actorId, factoryId);

    expect(tx.salesInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: SalesInvoiceStatus.POSTED,
          postingKey: returnKey,
          postedById: actorId,
        }),
      }),
    );
    expect(tx.finishedProductStockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        factoryId,
        lotId,
        salesInvoiceLineId: lineId,
        movementType: 'SALE',
        quantity: 2,
        unit: 'kg',
        balanceBefore: 5,
        balanceAfter: 3,
        actorId,
      }),
    });
  });

  it('does not post or write stock when the lot balance is insufficient', async () => {
    tx.salesInvoice.findFirst.mockResolvedValue({
      id: invoiceId,
      status: SalesInvoiceStatus.DRAFT,
      lines: [
        {
          id: lineId,
          finishedProductLotId: lotId,
          quantity: 6,
          unit: 'kg',
          finishedProductLot: {
            id: lotId,
            unit: 'kg',
            factoryId,
            qualityStatus: FinishedProductStatus.AVAILABLE,
          },
        },
      ],
    });

    await expect(
      service.post(invoiceId, returnKey, actorId, factoryId),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.salesInvoice.update).not.toHaveBeenCalled();
    expect(tx.finishedProductStockMovement.create).not.toHaveBeenCalled();
  });

  it('returns the posted result for a retry with the same posting key', async () => {
    tx.salesInvoice.findFirst.mockResolvedValue({
      id: invoiceId,
      status: SalesInvoiceStatus.POSTED,
      postingKey: returnKey,
      lines: [],
    });

    const result = await service.post(invoiceId, returnKey, actorId, factoryId);

    expect(result).toMatchObject({
      id: invoiceId,
      status: SalesInvoiceStatus.POSTED,
    });
    expect(tx.salesInvoice.update).not.toHaveBeenCalled();
    expect(tx.finishedProductStockMovement.create).not.toHaveBeenCalled();
  });

  it('posts a partial return as a linked stock increase with a credit total', async () => {
    const result = await service.createReturn(
      invoiceId,
      {
        idempotencyKey: returnKey,
        note: 'Customer returned damaged package',
        lines: [{ salesInvoiceLineId: lineId, quantity: 2 }],
      },
      actorId,
      factoryId,
    );

    expect(tx.salesReturn.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        factoryId,
        salesInvoiceId: invoiceId,
        idempotencyKey: returnKey,
        actorId,
        netTotal: new Prisma.Decimal('25.00'),
        taxTotal: new Prisma.Decimal('2.50'),
        grandTotal: new Prisma.Decimal('27.50'),
      }),
    });
    expect(tx.finishedProductStockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        lotId,
        salesReturnLineId: 'return-line-1',
        movementType: 'RETURN',
        quantity: 2,
        balanceBefore: 5,
        balanceAfter: 7,
        actorId,
      }),
    });
    expect(result).toMatchObject({ id: 'return-1' });
  });

  it('rejects return quantities above the unreturned sold quantity', async () => {
    tx.salesReturnLine.aggregate.mockResolvedValue({ _sum: { quantity: 3 } });

    await expect(
      service.createReturn(
        invoiceId,
        {
          idempotencyKey: returnKey,
          note: 'Too many items',
          lines: [{ salesInvoiceLineId: lineId, quantity: 2 }],
        },
        actorId,
        factoryId,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.salesReturn.create).not.toHaveBeenCalled();
    expect(tx.finishedProductStockMovement.create).not.toHaveBeenCalled();
  });
});

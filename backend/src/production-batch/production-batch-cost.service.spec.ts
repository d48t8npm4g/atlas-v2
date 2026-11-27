import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import {
  Prisma,
  ProductionMaterialCostStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateProductionBatchExpenseDto } from './dto/create-production-batch-expense.dto.js';
import { ReverseProductionBatchExpenseDto } from './dto/reverse-production-batch-expense.dto.js';
import {
  allocateCurrencyAmount,
  ProductionBatchCostService,
  snapshotRawMaterialCost,
} from './production-batch-cost.service.js';

function purchaseLine(input: {
  id: string;
  quantity: number;
  netAmount: string;
  allocatedCosts: string;
  currency?: string;
}) {
  return {
    id: input.id,
    quantity: input.quantity,
    unit: 'kg',
    netAmount: new Prisma.Decimal(input.netAmount),
    allocatedCosts: new Prisma.Decimal(input.allocatedCosts),
    purchaseInvoice: {
      id: `invoice-${input.id}`,
      supplier: 'Supplier A',
      invoiceNo: `INV-${input.id}`,
      invoiceDate: new Date('2026-10-01T00:00:00.000Z'),
      currency: input.currency ?? 'TRY',
      postedAt: new Date('2026-10-02T00:00:00.000Z'),
    },
  };
}

function transactionWith(lines: unknown[]) {
  const findMany = jest
    .fn<(args: unknown) => Promise<unknown[]>>()
    .mockResolvedValue(lines);
  const tx = {
    purchaseInvoiceLine: { findMany },
  } as unknown as Prisma.TransactionClient;
  return { tx, findMany };
}

describe('allocateCurrencyAmount', () => {
  it('splits shared overhead by active production time', () => {
    const allocations = allocateCurrencyAmount(new Prisma.Decimal('100.00'), [
      { id: 'batch-long', durationMilliseconds: 60_000 },
      { id: 'batch-short', durationMilliseconds: 40_000 },
    ]);

    expect(
      allocations.map(({ id, amount }) => [id, amount.toFixed(2)]),
    ).toEqual([
      ['batch-long', '60.00'],
      ['batch-short', '40.00'],
    ]);
  });

  it('distributes rounding remainders deterministically and preserves total', () => {
    const allocations = allocateCurrencyAmount(new Prisma.Decimal('1.00'), [
      { id: 'batch-c', durationMilliseconds: 1 },
      { id: 'batch-a', durationMilliseconds: 1 },
      { id: 'batch-b', durationMilliseconds: 1 },
    ]);

    expect(
      allocations
        .map(({ id, amount }) => [id, amount.toFixed(2)])
        .sort(([left], [right]) => String(left).localeCompare(String(right))),
    ).toEqual([
      ['batch-a', '0.34'],
      ['batch-b', '0.33'],
      ['batch-c', '0.33'],
    ]);
    expect(
      allocations
        .reduce(
          (total, allocation) => total.plus(allocation.amount),
          new Prisma.Decimal(0),
        )
        .toFixed(2),
    ).toBe('1.00');
  });

  it('rejects allocations without enough time or currency units', () => {
    expect(() =>
      allocateCurrencyAmount(new Prisma.Decimal('1.00'), [
        { id: 'batch-zero', durationMilliseconds: 0 },
        { id: 'batch-live', durationMilliseconds: 10 },
      ]),
    ).toThrow(BadRequestException);
    expect(() =>
      allocateCurrencyAmount(new Prisma.Decimal('0.01'), [
        { id: 'batch-a', durationMilliseconds: 1 },
        { id: 'batch-b', durationMilliseconds: 1 },
      ]),
    ).toThrow(BadRequestException);
  });
});

describe('snapshotRawMaterialCost', () => {
  it('freezes the weighted cost including allocated purchase charges', async () => {
    const { tx, findMany } = transactionWith([
      purchaseLine({
        id: 'line-one',
        quantity: 10,
        netAmount: '100.00',
        allocatedCosts: '20.00',
      }),
      purchaseLine({
        id: 'line-two',
        quantity: 10,
        netAmount: '200.00',
        allocatedCosts: '0.00',
      }),
    ]);
    const usedAt = new Date('2026-10-03T10:00:00.000Z');

    const snapshot = await snapshotRawMaterialCost(tx, {
      rawMaterialId: 'lot-id',
      factoryId: 'factory-id',
      quantityUsed: 5,
      unit: 'kg',
      usedAt,
    });

    expect(snapshot.materialCostStatus).toBe(
      ProductionMaterialCostStatus.COSTED,
    );
    expect(snapshot.costUnitPrice?.toFixed(2)).toBe('16.00');
    expect(snapshot.materialCostTotal?.toFixed(2)).toBe('80.00');
    expect(snapshot.costCurrency).toBe('TRY');
    expect(snapshot.costSourceCount).toBe(2);
    expect(snapshot.costSources).toHaveLength(2);
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({
      where: {
        rawMaterialId: 'lot-id',
        unit: 'kg',
        purchaseInvoice: {
          is: {
            factoryId: 'factory-id',
            status: 'POSTED',
            postedAt: { lte: usedAt },
          },
        },
      },
    });
  });

  it('does not invent a zero cost when no posted invoice source exists', async () => {
    const { tx } = transactionWith([]);
    const snapshot = await snapshotRawMaterialCost(tx, {
      rawMaterialId: 'opening-stock-lot',
      factoryId: 'factory-id',
      quantityUsed: 1,
      unit: 'kg',
      usedAt: new Date('2026-10-03T10:00:00.000Z'),
    });

    expect(snapshot.materialCostStatus).toBe(
      ProductionMaterialCostStatus.NO_PURCHASE_SOURCE,
    );
    expect(snapshot.materialCostTotal).toBeNull();
    expect(snapshot.costCurrency).toBeNull();
  });

  it('keeps mixed currencies unpriced instead of adding unlike amounts', async () => {
    const { tx } = transactionWith([
      purchaseLine({
        id: 'try-line',
        quantity: 10,
        netAmount: '100.00',
        allocatedCosts: '0.00',
        currency: 'TRY',
      }),
      purchaseLine({
        id: 'usd-line',
        quantity: 10,
        netAmount: '100.00',
        allocatedCosts: '0.00',
        currency: 'USD',
      }),
    ]);

    const snapshot = await snapshotRawMaterialCost(tx, {
      rawMaterialId: 'mixed-currency-lot',
      factoryId: 'factory-id',
      quantityUsed: 2,
      unit: 'kg',
      usedAt: new Date('2026-10-03T10:00:00.000Z'),
    });

    expect(snapshot.materialCostStatus).toBe(
      ProductionMaterialCostStatus.MIXED_CURRENCY,
    );
    expect(snapshot.materialCostTotal).toBeNull();
    expect(snapshot.costCurrency).toBeNull();
    expect(snapshot.costSourceCount).toBe(2);
  });
});

describe('ProductionBatchCostService expense ledger', () => {
  const batchId = 'batch-id';
  const factoryId = 'factory-id';
  const actorId = 'actor-id';
  let service: ProductionBatchCostService;
  let expenseModel: {
    findUnique: ReturnType<typeof jest.fn>;
    findFirst: ReturnType<typeof jest.fn>;
    create: ReturnType<typeof jest.fn>;
  };
  let batchModel: { findFirst: ReturnType<typeof jest.fn> };

  beforeEach(() => {
    expenseModel = {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
    };
    batchModel = { findFirst: jest.fn() };
    const tx = {
      productionBatch: batchModel,
      productionBatchExpense: expenseModel,
    } as unknown as Prisma.TransactionClient;
    const prisma = {
      $transaction: async (
        work: (client: Prisma.TransactionClient) => Promise<unknown>,
      ) => work(tx),
      productionBatchExpense: { findUnique: jest.fn() },
    } as unknown as PrismaService;
    service = new ProductionBatchCostService(prisma);
  });

  it('writes source-keyed, idempotent costs only for completed batches', async () => {
    expenseModel.findUnique.mockResolvedValue(null);
    batchModel.findFirst.mockResolvedValue({
      id: batchId,
      status: 'COMPLETED',
    });
    expenseModel.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'expense-id', ...data }),
    );
    const dto: CreateProductionBatchExpenseDto = {
      category: 'LABOR',
      sourceReference: '  shift   payroll 01  ',
      idempotencyKey: '00000000-0000-4000-8000-000000000001',
      amount: 120.5,
      currency: 'try',
      note: ' Evening shift ',
    };

    const result = await service.addExpense(batchId, dto, actorId, factoryId);
    const createArgs = expenseModel.create.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };

    expect(result).toMatchObject({ id: 'expense-id' });
    expect(createArgs.data).toMatchObject({
      productionBatchId: batchId,
      factoryId,
      category: 'LABOR',
      sourceReference: 'shift payroll 01',
      sourceKey: 'SHİFT PAYROLL 01',
      currency: 'TRY',
      note: 'Evening shift',
      actorId,
    });
    expect(createArgs.data.amount).toBeInstanceOf(Prisma.Decimal);
    expect((createArgs.data.amount as Prisma.Decimal).toFixed(2)).toBe(
      '120.50',
    );
  });

  it('rejects reuse of a submission key for different cost data', async () => {
    expenseModel.findUnique.mockResolvedValue({
      id: 'existing-expense',
      requestHash: 'f'.repeat(64),
    });
    const dto: CreateProductionBatchExpenseDto = {
      category: 'ENERGY',
      sourceReference: 'meter-1',
      idempotencyKey: '00000000-0000-4000-8000-000000000002',
      amount: 50,
      currency: 'TRY',
      note: 'Meter reading',
    };

    await expect(
      service.addExpense(batchId, dto, actorId, factoryId),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(expenseModel.create).not.toHaveBeenCalled();
  });

  it('reverses the original expense amount and currency without editing it', async () => {
    expenseModel.findUnique.mockResolvedValue(null);
    expenseModel.findFirst.mockResolvedValue({
      id: 'original-expense',
      category: 'ENERGY',
      amount: new Prisma.Decimal('75.25'),
      currency: 'TRY',
      reversesExpenseId: null,
      reversal: null,
    });
    expenseModel.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'reversal-expense', ...data }),
    );
    const dto: ReverseProductionBatchExpenseDto = {
      idempotencyKey: '00000000-0000-4000-8000-000000000003',
      sourceReference: 'REV-meter-1',
      note: 'Wrong meter reading',
    };

    await service.reverseExpense(
      batchId,
      'original-expense',
      dto,
      actorId,
      factoryId,
    );
    const createArgs = expenseModel.create.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(createArgs.data).toMatchObject({
      category: 'ENERGY',
      currency: 'TRY',
      reversesExpenseId: 'original-expense',
      actorId,
    });
    expect((createArgs.data.amount as Prisma.Decimal).toFixed(2)).toBe('75.25');
  });
});

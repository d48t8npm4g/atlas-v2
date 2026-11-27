import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  CoaStatus,
  ProductionBatchStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProductionBatchService } from './production-batch.service.js';

describe('ProductionBatchService production material stock transactions', () => {
  const batchId = 'batch-1';
  const rawMaterialId = 'raw-material-1';
  const batch = {
    id: batchId,
    batchNo: 'B-2026-001',
    productName: 'Finished product',
    status: ProductionBatchStatus.PLANNED,
  };
  const rawMaterial = {
    id: rawMaterialId,
    lotNo: 'LOT-001',
    quantity: 50,
    remaining: 30,
    reserved: 5,
    unit: 'kg',
    archivedAt: null,
    analysisStatus: 'COMPLETED',
  };
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    productionBatch: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    rawMaterial: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      updateMany: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    productionBatchMaterial: {
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
      delete: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    coaDocument: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    stockMovement: {
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    purchaseInvoiceLine: {
      findMany: jest.fn<(args: unknown) => Promise<unknown[]>>(),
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
  let service: ProductionBatchService;

  beforeEach(() => {
    jest.resetAllMocks();
    transaction.$queryRaw.mockResolvedValue([{ id: 'locked-row' }]);
    transaction.productionBatch.findFirst.mockResolvedValue(batch);
    transaction.rawMaterial.findFirst.mockResolvedValue(rawMaterial);
    transaction.rawMaterial.findUnique.mockResolvedValue({
      ...rawMaterial,
      remaining: 25,
    });
    transaction.rawMaterial.updateMany.mockResolvedValue({ count: 1 });
    transaction.productionBatchMaterial.findUnique.mockResolvedValue(null);
    transaction.productionBatchMaterial.create.mockResolvedValue({
      id: 'batch-material-1',
      quantityUsed: 5,
      unit: 'kg',
    });
    transaction.coaDocument.findFirst.mockResolvedValue({
      status: CoaStatus.APPROVED,
      expiryDate: null,
    });
    transaction.stockMovement.create.mockResolvedValue({ id: 'movement-1' });
    transaction.purchaseInvoiceLine.findMany.mockResolvedValue([]);
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    );
    service = new ProductionBatchService(prisma as unknown as PrismaService);
  });

  it('decrements stock and records one material and OUT movement atomically', async () => {
    transaction.rawMaterial.findFirst
      .mockResolvedValueOnce(rawMaterial)
      .mockResolvedValueOnce({ ...rawMaterial, remaining: 25 });
    const result = await service.addMaterial(batchId, rawMaterialId, 5, 'kg');

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        quantity: 50,
        remaining: 30,
        reserved: 5,
      },
      data: { remaining: 25 },
    });
    expect(transaction.productionBatchMaterial.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          quantityUsed: 5,
          unit: 'kg',
        }),
      }),
    );
    expect(transaction.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        rawMaterialId,
        type: 'OUT',
        quantity: 5,
        unit: 'kg',
        referenceNo: batch.batchNo,
      }),
    });
    expect(result).toMatchObject({
      id: 'batch-material-1',
      stock: { previousRemaining: 30, used: 5, newRemaining: 25 },
    });
    expect(transaction.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('consumes fractional stock without leaving a binary float remainder', async () => {
    transaction.rawMaterial.findFirst.mockResolvedValueOnce({
      ...rawMaterial,
      quantity: 0.3,
      remaining: 0.3,
      reserved: 0,
    });
    transaction.rawMaterial.findFirst.mockResolvedValueOnce({
      ...rawMaterial,
      quantity: 0.3,
      remaining: 0.1,
      reserved: 0,
    });

    const result = await service.addMaterial(batchId, rawMaterialId, 0.2, 'kg');

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        quantity: 0.3,
        remaining: 0.3,
        reserved: 0,
      },
      data: { remaining: 0.1 },
    });
    expect(result).toMatchObject({
      stock: { previousRemaining: 0.3, used: 0.2, newRemaining: 0.1 },
    });
  });

  it('rejects zero or non-finite quantities before opening a transaction', async () => {
    for (const quantity of [0, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        service.addMaterial(batchId, rawMaterialId, quantity, 'kg'),
      ).rejects.toBeInstanceOf(BadRequestException);
    }

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not add stock to a completed batch', async () => {
    transaction.productionBatch.findFirst.mockResolvedValueOnce({
      ...batch,
      status: ProductionBatchStatus.COMPLETED,
    });

    await expect(
      service.addMaterial(batchId, rawMaterialId, 5, 'kg'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transaction.rawMaterial.findFirst).not.toHaveBeenCalled();
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it.each([
    ['missing COA', null, 'COMPLETED', 'has no COA document'],
    [
      'unapproved latest COA',
      { status: CoaStatus.PENDING, expiryDate: null },
      'COMPLETED',
      'latest COA is not approved',
    ],
    [
      'unfinished analysis',
      { status: CoaStatus.APPROVED, expiryDate: null },
      'WAITING',
      'analysis is not complete',
    ],
    [
      'expired COA',
      { status: CoaStatus.APPROVED, expiryDate: new Date('2020-01-01') },
      'COMPLETED',
      'COA has expired',
    ],
  ] as const)(
    'does not consume a lot with %s',
    async (_caseName, latestCoa, analysisStatus, message) => {
      transaction.coaDocument.findFirst.mockResolvedValueOnce(latestCoa);
      transaction.rawMaterial.findFirst.mockResolvedValueOnce({
        ...rawMaterial,
        analysisStatus,
      });

      await expect(
        service.addMaterial(batchId, rawMaterialId, 5, 'kg'),
      ).rejects.toThrow(message);

      expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
      expect(transaction.productionBatchMaterial.create).not.toHaveBeenCalled();
      expect(transaction.stockMovement.create).not.toHaveBeenCalled();
    },
  );

  it('rejects insufficient remaining stock without recording consumption', async () => {
    transaction.rawMaterial.updateMany.mockResolvedValueOnce({ count: 0 });
    transaction.rawMaterial.findFirst
      .mockResolvedValueOnce(rawMaterial)
      .mockResolvedValueOnce({ ...rawMaterial, remaining: 3 });

    await expect(
      service.addMaterial(batchId, rawMaterialId, 5, 'kg'),
    ).rejects.toThrow('Insufficient stock. Available: 3 kg.');

    expect(transaction.productionBatchMaterial.create).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('rejects adding the same lot twice to a batch', async () => {
    transaction.productionBatchMaterial.findUnique.mockResolvedValueOnce({
      id: 'existing-material',
    });

    await expect(
      service.addMaterial(batchId, rawMaterialId, 5, 'kg'),
    ).rejects.toThrow('is already added to production batch');

    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('restores stock and records one IN movement when removing a batch lot', async () => {
    transaction.productionBatchMaterial.findUnique.mockResolvedValueOnce({
      quantityUsed: 5,
      unit: 'kg',
    });
    transaction.rawMaterial.findFirst
      .mockResolvedValueOnce({ ...rawMaterial, remaining: 25 })
      .mockResolvedValueOnce({ ...rawMaterial, remaining: 30 });

    const result = await service.removeMaterial(batchId, rawMaterialId);

    expect(transaction.productionBatchMaterial.delete).toHaveBeenCalledWith({
      where: {
        productionBatchId_rawMaterialId: {
          productionBatchId: batchId,
          rawMaterialId,
        },
      },
    });
    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        quantity: 50,
        unit: 'kg',
        reserved: 5,
        remaining: 25,
      },
      data: { remaining: 30 },
    });
    expect(transaction.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        rawMaterialId,
        type: 'IN',
        quantity: 5,
        unit: 'kg',
        referenceNo: batch.batchNo,
      }),
    });
    expect(result).toMatchObject({
      success: true,
      stock: { previousRemaining: 25, restored: 5, newRemaining: 30 },
    });
  });

  it('does not remove batch materials from a terminal batch', async () => {
    transaction.productionBatch.findFirst.mockResolvedValueOnce({
      ...batch,
      status: ProductionBatchStatus.CANCELLED,
    });

    await expect(
      service.removeMaterial(batchId, rawMaterialId),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transaction.productionBatchMaterial.delete).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
  });

  it('does not restore stock beyond available quantity after reservations', async () => {
    transaction.productionBatchMaterial.findUnique.mockResolvedValueOnce({
      quantityUsed: 5,
      unit: 'kg',
    });
    transaction.rawMaterial.findFirst.mockResolvedValueOnce({
      ...rawMaterial,
      quantity: 30,
      remaining: 7,
      reserved: 20,
    });

    await expect(
      service.removeMaterial(batchId, rawMaterialId),
    ).rejects.toThrow('Returning this material would exceed total stock');

    expect(transaction.productionBatchMaterial.delete).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
  });

  it('does not restore a batch material if its unit changed', async () => {
    transaction.productionBatchMaterial.findUnique.mockResolvedValueOnce({
      quantityUsed: 5,
      unit: 'kg',
    });
    transaction.rawMaterial.findFirst.mockResolvedValueOnce({
      ...rawMaterial,
      unit: 'lb',
    });

    await expect(
      service.removeMaterial(batchId, rawMaterialId),
    ).rejects.toThrow(
      'The material unit changed after it was added to this batch.',
    );

    expect(transaction.productionBatchMaterial.delete).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
  });
});

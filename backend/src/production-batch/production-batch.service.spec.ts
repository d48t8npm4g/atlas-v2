import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ProductionBatchStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProductionBatchService } from './production-batch.service.js';

describe('ProductionBatchService.updateStatus', () => {
  const batchId = 'batch-1';
  const completedAt = new Date('2026-10-15T09:30:00.000Z');
  const completedBatch = {
    id: batchId,
    batchNo: 'BATCH-001',
    factoryId: 'default-factory',
    productName: 'Trial product',
    unit: 'kg',
    status: ProductionBatchStatus.COMPLETED,
    actualQuantity: null,
    actualQuantitySourceRef: null,
    completedAt,
  };
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    productionBatchStage: {
      count: jest.fn<(args: unknown) => Promise<number>>(),
    },
    finishedProductLot: {
      create:
        jest.fn<
          (args: { data: Record<string, unknown> }) => Promise<unknown>
        >(),
    },
    productionBatch: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      update:
        jest.fn<
          (args: {
            where: { id: string };
            data: Record<string, unknown>;
          }) => Promise<unknown>
        >(),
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
    jest.clearAllMocks();
    transaction.$queryRaw.mockResolvedValue([{ id: batchId }]);
    transaction.productionBatchStage.count.mockResolvedValue(0);
    transaction.productionBatch.findFirst.mockResolvedValue(completedBatch);
    transaction.productionBatch.update.mockImplementation(({ data }) =>
      Promise.resolve({
        ...completedBatch,
        ...data,
      }),
    );
    transaction.finishedProductLot.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'finished-lot-1', ...data }),
    );
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    );
    service = new ProductionBatchService(prisma as unknown as PrismaService);
  });

  it('requires a source reference before recording missing historical output', async () => {
    await expect(
      service.updateStatus(batchId, ProductionBatchStatus.COMPLETED, 420),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transaction.productionBatch.update).not.toHaveBeenCalled();
  });

  it('trims and stores the verified source reference without changing completion time', async () => {
    const result = await service.updateStatus(
      batchId,
      ProductionBatchStatus.COMPLETED,
      420,
      '  Batch sheet 2026-041  ',
    );

    expect(transaction.productionBatch.update).toHaveBeenCalledWith({
      where: { id: batchId, factoryId: 'default-factory' },
      data: {
        actualQuantity: 420,
        actualQuantitySourceRef: 'Batch sheet 2026-041',
        unit: 'kg',
      },
    });
    expect(result).toMatchObject({
      status: ProductionBatchStatus.COMPLETED,
      actualQuantity: 420,
      actualQuantitySourceRef: 'Batch sheet 2026-041',
      completedAt,
      finishedProductLot: expect.objectContaining({
        lotNo: 'BATCH-001',
        quantityProduced: 420,
        unit: 'kg',
        sourceReference: 'Batch sheet 2026-041',
        createdById: null,
      }),
    });
  });

  it('keeps a repeated completed request without quantity as a no-op', async () => {
    const result = await service.updateStatus(
      batchId,
      ProductionBatchStatus.COMPLETED,
    );

    expect(result).toBe(completedBatch);
    expect(transaction.productionBatch.update).not.toHaveBeenCalled();
  });

  it('does not require a source reference for a newly completed batch', async () => {
    const inProgressBatch = {
      ...completedBatch,
      status: ProductionBatchStatus.IN_PROGRESS,
      actualQuantity: null,
      completedAt: null,
    };
    transaction.productionBatch.findFirst.mockResolvedValueOnce(
      inProgressBatch,
    );

    const result = await service.updateStatus(
      batchId,
      ProductionBatchStatus.COMPLETED,
      425,
    );

    expect(transaction.productionBatch.update).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      status: ProductionBatchStatus.COMPLETED,
      actualQuantity: 425,
      finishedProductLot: {
        lotNo: 'BATCH-001',
        quantityProduced: 425,
        unit: 'kg',
      },
    });
    expect(transaction.finishedProductLot.create).toHaveBeenCalledTimes(1);
    expect(result.completedAt).toBeInstanceOf(Date);
  });

  it('requires the finished-product unit to match the batch unit', async () => {
    const inProgressBatch = {
      ...completedBatch,
      status: ProductionBatchStatus.IN_PROGRESS,
      actualQuantity: null,
      completedAt: null,
    };
    transaction.productionBatch.findFirst.mockResolvedValueOnce(
      inProgressBatch,
    );

    await expect(
      service.updateStatus(
        batchId,
        ProductionBatchStatus.COMPLETED,
        425,
        undefined,
        'default-factory',
        'litre',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(transaction.productionBatch.update).not.toHaveBeenCalled();
    expect(transaction.finishedProductLot.create).not.toHaveBeenCalled();
  });

  it.each([
    [ProductionBatchStatus.PLANNED, ProductionBatchStatus.IN_PROGRESS],
    [ProductionBatchStatus.PLANNED, ProductionBatchStatus.CANCELLED],
    [ProductionBatchStatus.IN_PROGRESS, ProductionBatchStatus.COMPLETED],
    [ProductionBatchStatus.IN_PROGRESS, ProductionBatchStatus.CANCELLED],
  ] as const)('allows the valid transition %s -> %s', async (from, to) => {
    transaction.productionBatch.findFirst.mockResolvedValueOnce({
      ...completedBatch,
      status: from,
      actualQuantity: null,
    });

    await service.updateStatus(
      batchId,
      to,
      to === ProductionBatchStatus.COMPLETED ? 425 : undefined,
    );

    const updateCall = transaction.productionBatch.update.mock.calls[0]?.[0];
    expect(updateCall?.where).toEqual({
      id: batchId,
      factoryId: 'default-factory',
    });
    expect(updateCall?.data.status).toBe(to);
    if (to === ProductionBatchStatus.IN_PROGRESS) {
      expect(updateCall?.data.startedAt).toBeInstanceOf(Date);
    }
    if (to === ProductionBatchStatus.COMPLETED) {
      expect(updateCall?.data.completedAt).toBeInstanceOf(Date);
      expect(updateCall?.data.actualQuantity).toBe(425);
    }
  });

  it.each([
    [ProductionBatchStatus.PLANNED, ProductionBatchStatus.COMPLETED],
    [ProductionBatchStatus.IN_PROGRESS, ProductionBatchStatus.PLANNED],
    [ProductionBatchStatus.COMPLETED, ProductionBatchStatus.PLANNED],
    [ProductionBatchStatus.COMPLETED, ProductionBatchStatus.IN_PROGRESS],
    [ProductionBatchStatus.COMPLETED, ProductionBatchStatus.CANCELLED],
    [ProductionBatchStatus.CANCELLED, ProductionBatchStatus.PLANNED],
    [ProductionBatchStatus.CANCELLED, ProductionBatchStatus.IN_PROGRESS],
    [ProductionBatchStatus.CANCELLED, ProductionBatchStatus.COMPLETED],
  ] as const)('rejects the invalid transition %s -> %s', async (from, to) => {
    transaction.productionBatch.findFirst.mockResolvedValueOnce({
      ...completedBatch,
      status: from,
      actualQuantity: from === ProductionBatchStatus.COMPLETED ? 420 : null,
    });

    await expect(
      service.updateStatus(
        batchId,
        to,
        to === ProductionBatchStatus.COMPLETED ? 425 : undefined,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction.productionBatch.update).not.toHaveBeenCalled();
  });

  it.each([undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'requires a positive finite output quantity when completing an active batch (%s)',
    async (actualQuantity) => {
      transaction.productionBatch.findFirst.mockResolvedValueOnce({
        ...completedBatch,
        status: ProductionBatchStatus.IN_PROGRESS,
        actualQuantity: null,
        completedAt: null,
      });

      await expect(
        service.updateStatus(
          batchId,
          ProductionBatchStatus.COMPLETED,
          actualQuantity,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(transaction.productionBatch.update).not.toHaveBeenCalled();
    },
  );

  it('rejects updates when the production batch no longer exists', async () => {
    transaction.productionBatch.findFirst.mockResolvedValueOnce(null);

    await expect(
      service.updateStatus(batchId, ProductionBatchStatus.CANCELLED),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(transaction.productionBatch.update).not.toHaveBeenCalled();
  });

  it('does not allow a recorded completion quantity to be replaced', async () => {
    transaction.productionBatch.findFirst.mockResolvedValueOnce({
      ...completedBatch,
      actualQuantity: 420,
      actualQuantitySourceRef: 'Batch sheet 2026-041',
    });

    await expect(
      service.updateStatus(batchId, ProductionBatchStatus.COMPLETED, 421),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(transaction.productionBatch.update).not.toHaveBeenCalled();
  });
});

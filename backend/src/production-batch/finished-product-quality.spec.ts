import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { FinishedProductStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProductionBatchService } from './production-batch.service.js';

describe('ProductionBatchService finished product quality decisions', () => {
  const batchId = 'batch-1';
  const lotId = 'finished-lot-1';
  const at = new Date('2026-11-26T12:00:00.000Z');
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    productionBatch: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    finishedProductLot: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    finishedProductQualityEvent: {
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    finishedProductStockMovement: {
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
  let service: ProductionBatchService;

  beforeEach(() => {
    jest.clearAllMocks();
    transaction.$queryRaw.mockResolvedValue([{ id: batchId }]);
    transaction.productionBatch.findFirst.mockResolvedValue({ id: batchId });
    transaction.finishedProductLot.findFirst
      .mockResolvedValueOnce({
        id: lotId,
        qualityStatus: FinishedProductStatus.QUARANTINE,
        quantityProduced: 25,
        unit: 'kg',
        updatedAt: at,
      })
      .mockResolvedValueOnce({
        id: lotId,
        qualityStatus: FinishedProductStatus.AVAILABLE,
        qualityEvents: [
          {
            id: 'quality-event-1',
            fromStatus: FinishedProductStatus.QUARANTINE,
            toStatus: FinishedProductStatus.AVAILABLE,
            note: 'QA result passed',
            actorId: 'quality-1',
            createdAt: at,
          },
        ],
        stockMovements: [
          {
            movementType: 'QUALITY_RELEASE',
            quantity: 25,
            balanceAfter: 25,
          },
        ],
      });
    transaction.finishedProductQualityEvent.create.mockResolvedValue({
      id: 'quality-event-1',
    });
    prisma.$transaction.mockImplementation((callback) => callback(transaction));
    service = new ProductionBatchService(prisma as unknown as PrismaService);
  });

  it('records an actor and reason, then returns the lot with its quality history', async () => {
    const result = await service.decideFinishedProductQuality(
      batchId,
      FinishedProductStatus.AVAILABLE,
      '  QA result passed  ',
      'quality-1',
      'factory-1',
    );

    expect(transaction.finishedProductQualityEvent.create).toHaveBeenCalledWith(
      {
        data: expect.objectContaining({
          lotId,
          fromStatus: FinishedProductStatus.QUARANTINE,
          toStatus: FinishedProductStatus.AVAILABLE,
          note: 'QA result passed',
          actorId: 'quality-1',
          createdAt: expect.any(Date),
        }),
      },
    );
    expect(
      transaction.finishedProductStockMovement.create,
    ).toHaveBeenCalledWith({
      data: expect.objectContaining({
        factoryId: 'factory-1',
        lotId,
        qualityEventId: 'quality-event-1',
        idempotencyKey: 'finished-product-release:quality-event-1',
        movementType: 'QUALITY_RELEASE',
        quantity: 25,
        unit: 'kg',
        balanceBefore: 0,
        balanceAfter: 25,
        actorId: 'quality-1',
        note: 'QA result passed',
        createdAt: expect.any(Date),
      }),
    });
    expect(result).toMatchObject({
      id: lotId,
      qualityStatus: FinishedProductStatus.AVAILABLE,
      qualityEvents: [{ note: 'QA result passed' }],
      stockMovements: [{ quantity: 25, balanceAfter: 25 }],
    });
  });

  it('does not create available stock when quality rejects the lot', async () => {
    transaction.finishedProductLot.findFirst
      .mockReset()
      .mockResolvedValueOnce({
        id: lotId,
        qualityStatus: FinishedProductStatus.QUARANTINE,
        quantityProduced: 25,
        unit: 'kg',
        updatedAt: at,
      })
      .mockResolvedValueOnce({
        id: lotId,
        qualityStatus: FinishedProductStatus.REJECTED,
        stockMovements: [],
      });
    transaction.finishedProductQualityEvent.create.mockResolvedValue({
      id: 'quality-event-rejected',
    });

    const result = await service.decideFinishedProductQuality(
      batchId,
      FinishedProductStatus.REJECTED,
      'QA failed',
      'quality-1',
      'factory-1',
    );

    expect(
      transaction.finishedProductStockMovement.create,
    ).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      qualityStatus: FinishedProductStatus.REJECTED,
      stockMovements: [],
    });
  });

  it('rejects a second decision after the lot leaves quarantine', async () => {
    transaction.finishedProductLot.findFirst.mockReset();
    transaction.finishedProductLot.findFirst.mockResolvedValue({
      id: lotId,
      qualityStatus: FinishedProductStatus.REJECTED,
    });

    await expect(
      service.decideFinishedProductQuality(
        batchId,
        FinishedProductStatus.AVAILABLE,
        'retry',
        'quality-1',
        'factory-1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(
      transaction.finishedProductQualityEvent.create,
    ).not.toHaveBeenCalled();
  });

  it('requires a non-empty decision note', async () => {
    await expect(
      service.decideFinishedProductQuality(
        batchId,
        FinishedProductStatus.REJECTED,
        '  ',
        'quality-1',
        'factory-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

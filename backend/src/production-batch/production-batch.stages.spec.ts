import { ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  ProductionBatchStatus,
  ProductionStageEventType,
  ProductionStageStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProductionBatchService } from './production-batch.service.js';

describe('ProductionBatchService production stages', () => {
  const batchId = 'batch-1';
  const stageId = 'stage-1';
  const at = new Date('2026-11-26T08:00:00.000Z');
  let stage: Record<string, unknown>;
  let updatedStage: Record<string, unknown>;
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    productionBatch: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    productionBatchStage: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      update: jest.fn<(args: unknown) => Promise<unknown>>(),
      delete: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    productionStageEvent: {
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
    stage = {
      id: stageId,
      productionBatchId: batchId,
      stageCode: 'MIXING',
      stageName: 'Mixing',
      targetMinutes: 2,
      status: ProductionStageStatus.PLANNED,
      startedAt: null,
      completedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    updatedStage = { ...stage, status: ProductionStageStatus.IN_PROGRESS };
    transaction.$queryRaw.mockResolvedValue([{ id: batchId }]);
    transaction.productionBatch.findFirst.mockResolvedValue({
      id: batchId,
      status: ProductionBatchStatus.IN_PROGRESS,
    });
    transaction.productionBatchStage.findFirst.mockImplementation((args) => {
      const query = args as {
        where?: { status?: unknown };
        include?: unknown;
      };
      if (query.include) {
        return Promise.resolve({
          ...updatedStage,
          events: [
            {
              id: 'event-1',
              ledgerSequence: 9007199254740993n,
              stageId,
              eventType: ProductionStageEventType.START,
              downtimeReason: null,
              note: null,
              actorId: 'actor-1',
              occurredAt: at,
            },
          ],
        });
      }
      if (query.where?.status) return Promise.resolve(null);
      return Promise.resolve(stage);
    });
    transaction.productionBatchStage.update.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({
          ...stage,
          ...data,
        }),
    );
    transaction.productionBatchStage.delete.mockResolvedValue(stage);
    transaction.productionStageEvent.create.mockResolvedValue({
      id: 'event-1',
    });
    prisma.$transaction.mockImplementation((callback) => callback(transaction));
    service = new ProductionBatchService(prisma as unknown as PrismaService);
  });

  it('records the authenticated actor and returns JSON-safe event positions', async () => {
    const result = await service.startStage(
      batchId,
      stageId,
      'actor-1',
      'factory-1',
    );

    expect(transaction.productionStageEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        stageId,
        eventType: ProductionStageEventType.START,
        actorId: 'actor-1',
      }),
    });
    expect(result).toMatchObject({
      status: ProductionStageStatus.IN_PROGRESS,
      events: [{ ledgerSequence: '9007199254740993' }],
    });
    expect(() => JSON.stringify(result)).not.toThrow();
  });

  it('rejects an invalid stage transition before writing an event', async () => {
    stage = { ...stage, status: ProductionStageStatus.IN_PROGRESS };

    await expect(
      service.startStage(batchId, stageId, 'actor-1', 'factory-1'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(transaction.productionBatchStage.update).not.toHaveBeenCalled();
    expect(transaction.productionStageEvent.create).not.toHaveBeenCalled();
  });

  it('allows removal of an unstarted stage so a batch can be closed', async () => {
    await service.deletePlannedStage(batchId, stageId, 'factory-1');

    expect(transaction.productionBatchStage.delete).toHaveBeenCalledWith({
      where: { id: stageId },
    });
  });

  it('keeps a started stage and its history immutable', async () => {
    stage = { ...stage, status: ProductionStageStatus.IN_PROGRESS };

    await expect(
      service.deletePlannedStage(batchId, stageId, 'factory-1'),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(transaction.productionBatchStage.delete).not.toHaveBeenCalled();
  });
});

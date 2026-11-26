import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  FinishedProductStatus,
  ProductionBatchStatus,
  ProductionSafetyIncidentType,
  ProductionSafetySeverity,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProductionLineService } from './production-line.service.js';

describe('ProductionLineService.getPerformance', () => {
  it('calculates output, release, on-time, completeness, and safety separately', async () => {
    const start = new Date('2026-11-01T08:00:00.000Z');
    const finish = new Date('2026-11-01T09:00:00.000Z');
    const findMany = jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
      {
        id: 'line-1',
        code: 'FILLING',
        name: 'Filling Line',
        isActive: true,
        targetDurationMinutes: 60,
        batches: [
          {
            plannedQuantity: 100,
            actualQuantity: 95,
            actualQuantitySourceRef: 'batch-sheet-1',
            unit: 'kg',
            targetDurationMinutes: 60,
            startedAt: start,
            completedAt: finish,
            finishedProductLot: {
              qualityStatus: FinishedProductStatus.AVAILABLE,
            },
          },
          {
            plannedQuantity: 20,
            actualQuantity: 19,
            actualQuantitySourceRef: null,
            unit: 'pcs',
            targetDurationMinutes: null,
            startedAt: start,
            completedAt: finish,
            finishedProductLot: {
              qualityStatus: FinishedProductStatus.REJECTED,
            },
          },
        ],
        safetyIncidents: [
          { id: 'incident-1', severity: ProductionSafetySeverity.HIGH },
        ],
      },
    ]);
    const prisma = {
      productionLine: { findMany },
    } as unknown as PrismaService;
    const service = new ProductionLineService(prisma);

    const result = await service.getPerformance(
      undefined,
      undefined,
      'factory-1',
    );
    const metrics = (result[0] as { metrics: Record<string, unknown> }).metrics;

    expect(metrics.outputByUnit).toEqual([
      {
        unit: 'kg',
        planned: 100,
        actual: 95,
        batchCount: 1,
        targetAttainmentPercent: 95,
      },
      {
        unit: 'pcs',
        planned: 20,
        actual: 19,
        batchCount: 1,
        targetAttainmentPercent: 95,
      },
    ]);
    expect(metrics.quality).toMatchObject({
      releasedLots: 1,
      rejectedLots: 1,
      assessedLotCount: 2,
      releaseRatePercent: 50,
    });
    expect(metrics.onTime).toMatchObject({
      eligibleBatchCount: 1,
      onTimeBatchCount: 1,
      ratePercent: 100,
    });
    expect(metrics.recordFieldCompleteness).toMatchObject({
      assessedBatchCount: 2,
      fieldsPerBatch: 6,
      ratePercent: (11 / 12) * 100,
    });
    expect(metrics.safety).toMatchObject({
      reportedIncidentCount: 1,
      zeroReportsMeansNotAssessed: true,
      exposureHours: null,
    });
  });

  it('keeps quality and on-time ratios unknown with no eligible records or configured duration', async () => {
    const findMany = jest.fn<() => Promise<unknown[]>>().mockResolvedValue([
      {
        id: 'line-2',
        code: 'PACKING',
        name: 'Packing Line',
        isActive: true,
        targetDurationMinutes: null,
        batches: [],
        safetyIncidents: [],
      },
    ]);
    const service = new ProductionLineService({
      productionLine: { findMany },
    } as unknown as PrismaService);

    const result = await service.getPerformance();

    expect(result[0]?.metrics.quality.releaseRatePercent).toBeNull();
    expect(result[0]?.metrics.onTime.ratePercent).toBeNull();
    expect(result[0]?.metrics.recordFieldCompleteness.ratePercent).toBeNull();
    expect(result[0]?.metrics.safety.reportedIncidentCount).toBe(0);
    expect(result[0]?.metrics.safety.zeroReportsMeansNotAssessed).toBe(true);
  });
});

describe('ProductionLineService.createSafetyIncident', () => {
  const findFirst = jest.fn<() => Promise<unknown>>();
  const create =
    jest.fn<(args: { data: Record<string, unknown> }) => Promise<unknown>>();
  const service = new ProductionLineService({
    productionBatch: { findFirst },
    productionSafetyIncident: { create },
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    findFirst.mockResolvedValue({
      id: 'batch-1',
      status: ProductionBatchStatus.IN_PROGRESS,
      productionLineId: 'line-1',
    });
    create.mockImplementation(({ data }) => Promise.resolve(data));
  });

  it('stores the selected factory, assigned line, and authenticated actor', async () => {
    const dto = {
      incidentType: ProductionSafetyIncidentType.NEAR_MISS,
      severity: ProductionSafetySeverity.MEDIUM,
      note: 'Guard was loose',
    };

    await service.createSafetyIncident('batch-1', dto, 'actor-1', 'factory-1');

    expect(findFirst).toHaveBeenCalledWith({
      where: { id: 'batch-1', factoryId: 'factory-1' },
      select: { id: true, status: true, productionLineId: true },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        factoryId: 'factory-1',
        productionBatchId: 'batch-1',
        productionLineId: 'line-1',
        actorId: 'actor-1',
        note: 'Guard was loose',
      }),
    });
  });

  it('rejects incidents attached to cancelled batches', async () => {
    findFirst.mockResolvedValueOnce({
      id: 'batch-1',
      status: ProductionBatchStatus.CANCELLED,
      productionLineId: null,
    });

    await expect(
      service.createSafetyIncident(
        'batch-1',
        {
          incidentType: ProductionSafetyIncidentType.NEAR_MISS,
          severity: ProductionSafetySeverity.LOW,
          note: 'Safety note',
        },
        'actor-1',
      ),
    ).rejects.toThrow(
      'A safety incident cannot be logged on a cancelled batch.',
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('rejects future incident timestamps', async () => {
    await expect(
      service.createSafetyIncident(
        'batch-1',
        {
          incidentType: ProductionSafetyIncidentType.NEAR_MISS,
          severity: ProductionSafetySeverity.LOW,
          note: 'Safety note',
          occurredAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        },
        'actor-1',
      ),
    ).rejects.toThrow('Incident time is invalid or in the future.');
    expect(create).not.toHaveBeenCalled();
  });
});

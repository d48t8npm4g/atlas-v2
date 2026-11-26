import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  FinishedProductStatus,
  Prisma,
  ProductionBatchStatus,
  ProductionSafetySeverity,
} from '../generated/prisma/client.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { parseUtcDateOnlyBoundary } from '../shared/date-range.js';
import { CreateProductionLineDto } from './dto/create-production-line.dto.js';
import { CreateProductionSafetyIncidentDto } from './dto/create-production-safety-incident.dto.js';

function parseDate(value: string | undefined, endExclusive = false) {
  if (!value) return undefined;
  try {
    return parseUtcDateOnlyBoundary(value, endExclusive, {
      format: 'Production line dates must use YYYY-MM-DD format.',
      invalid: 'Production line date is invalid.',
    });
  } catch {
    throw new BadRequestException('Production line date is invalid.');
  }
}

function normalizeCode(value: string) {
  const code = value.trim().replace(/\s+/g, '_').toUpperCase();
  if (!/^[A-Z0-9_-]{1,40}$/.test(code)) {
    throw new BadRequestException('Production line code is invalid.');
  }
  return code;
}

@Injectable()
export class ProductionLineService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(factoryId = DEFAULT_FACTORY_ID) {
    const lines = await this.prisma.productionLine.findMany({
      where: { factoryId },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }, { id: 'asc' }],
      include: {
        _count: { select: { batches: true, safetyIncidents: true } },
      },
    });
    return { data: lines };
  }

  async create(dto: CreateProductionLineDto, factoryId = DEFAULT_FACTORY_ID) {
    const code = normalizeCode(dto.code);
    const name = dto.name.trim();
    if (!name)
      throw new BadRequestException('Production line name is required.');
    try {
      return await this.prisma.productionLine.create({
        data: {
          factoryId,
          code,
          name,
          targetDurationMinutes: dto.targetDurationMinutes ?? null,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'A production line with this code already exists in the factory.',
        );
      }
      throw error;
    }
  }

  async getPerformance(
    from?: string,
    to?: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const fromDate = parseDate(from);
    const toDateExclusive = parseDate(to, true);
    if (fromDate && toDateExclusive && fromDate >= toDateExclusive) {
      throw new BadRequestException(
        'Start date must be on or before end date.',
      );
    }
    const completedAt = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDateExclusive ? { lt: toDateExclusive } : {}),
    };
    const occurredAt = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDateExclusive ? { lt: toDateExclusive } : {}),
    };
    const lines = await this.prisma.productionLine.findMany({
      where: { factoryId },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }, { id: 'asc' }],
      include: {
        batches: {
          where: {
            factoryId,
            status: ProductionBatchStatus.COMPLETED,
            ...(Object.keys(completedAt).length ? { completedAt } : {}),
          },
          select: {
            plannedQuantity: true,
            actualQuantity: true,
            actualQuantitySourceRef: true,
            unit: true,
            targetDurationMinutes: true,
            startedAt: true,
            completedAt: true,
            finishedProductLot: { select: { qualityStatus: true } },
          },
        },
        safetyIncidents: {
          where: {
            factoryId,
            ...(Object.keys(occurredAt).length ? { occurredAt } : {}),
          },
          select: { id: true, severity: true },
        },
      },
    });

    return lines.map((line) => {
      const batches = line.batches;
      const completedCount = batches.length;
      const outputTotals = new Map<
        string,
        { planned: number; actual: number; count: number }
      >();
      for (const batch of batches) {
        if (
          batch.plannedQuantity === null ||
          batch.actualQuantity === null ||
          !batch.unit ||
          !Number.isFinite(batch.plannedQuantity) ||
          !Number.isFinite(batch.actualQuantity)
        ) {
          continue;
        }
        const total = outputTotals.get(batch.unit) ?? {
          planned: 0,
          actual: 0,
          count: 0,
        };
        total.planned += batch.plannedQuantity;
        total.actual += batch.actualQuantity;
        total.count += 1;
        outputTotals.set(batch.unit, total);
      }
      const outputByUnit = [...outputTotals.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([unit, totals]) => ({
          unit,
          planned: totals.planned,
          actual: totals.actual,
          batchCount: totals.count,
          targetAttainmentPercent:
            totals.planned > 0 ? (totals.actual / totals.planned) * 100 : null,
        }));

      const releasedLots = batches.filter(
        (batch) =>
          batch.finishedProductLot?.qualityStatus ===
          FinishedProductStatus.AVAILABLE,
      ).length;
      const rejectedLots = batches.filter(
        (batch) =>
          batch.finishedProductLot?.qualityStatus ===
          FinishedProductStatus.REJECTED,
      ).length;
      const qualitySampleCount = releasedLots + rejectedLots;
      const durations = batches.flatMap((batch) => {
        if (
          !batch.startedAt ||
          !batch.completedAt ||
          batch.targetDurationMinutes === null
        ) {
          return [];
        }
        return [
          {
            duration: batch.completedAt.getTime() - batch.startedAt.getTime(),
            target: batch.targetDurationMinutes * 60_000,
          },
        ];
      });
      const onTimeCount = durations.filter(
        ({ duration, target }) => duration >= 0 && duration <= target,
      ).length;
      const requiredRecordFields = batches.reduce((total, batch) => {
        return (
          total +
          [
            batch.plannedQuantity !== null,
            batch.actualQuantity !== null,
            Boolean(batch.actualQuantitySourceRef?.trim()),
            Boolean(batch.unit),
            batch.startedAt !== null,
            batch.completedAt !== null,
          ].filter(Boolean).length
        );
      }, 0);
      const completenessDenominator = completedCount * 6;
      const severityCounts = Object.fromEntries(
        Object.values(ProductionSafetySeverity).map((severity) => [
          severity,
          line.safetyIncidents.filter(
            (incident) => incident.severity === severity,
          ).length,
        ]),
      );

      return {
        id: line.id,
        code: line.code,
        name: line.name,
        isActive: line.isActive,
        targetDurationMinutes: line.targetDurationMinutes,
        metrics: {
          completedBatchCount: completedCount,
          outputByUnit,
          quality: {
            releasedLots,
            rejectedLots,
            assessedLotCount: qualitySampleCount,
            releaseRatePercent:
              qualitySampleCount > 0
                ? (releasedLots / qualitySampleCount) * 100
                : null,
          },
          onTime: {
            eligibleBatchCount: durations.length,
            onTimeBatchCount: onTimeCount,
            ratePercent:
              durations.length > 0
                ? (onTimeCount / durations.length) * 100
                : null,
          },
          recordFieldCompleteness: {
            assessedBatchCount: completedCount,
            fieldsPerBatch: 6,
            ratePercent:
              completenessDenominator > 0
                ? (requiredRecordFields / completenessDenominator) * 100
                : null,
          },
          safety: {
            reportedIncidentCount: line.safetyIncidents.length,
            bySeverity: severityCounts,
            zeroReportsMeansNotAssessed: true,
            exposureHours: null,
          },
        },
      };
    });
  }

  async createSafetyIncident(
    productionBatchId: string,
    dto: CreateProductionSafetyIncidentDto,
    actorId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const batch = await this.prisma.productionBatch.findFirst({
      where: { id: productionBatchId, factoryId },
      select: { id: true, status: true, productionLineId: true },
    });
    if (!batch) throw new NotFoundException('Production batch not found.');
    if (batch.status === ProductionBatchStatus.CANCELLED) {
      throw new ConflictException(
        'A safety incident cannot be logged on a cancelled batch.',
      );
    }
    const occurredAt = dto.occurredAt ? new Date(dto.occurredAt) : new Date();
    if (
      !Number.isFinite(occurredAt.getTime()) ||
      occurredAt.getTime() > Date.now() + 5 * 60_000
    ) {
      throw new BadRequestException(
        'Incident time is invalid or in the future.',
      );
    }
    return this.prisma.productionSafetyIncident.create({
      data: {
        factoryId,
        productionLineId: batch.productionLineId,
        productionBatchId: batch.id,
        incidentType: dto.incidentType,
        severity: dto.severity,
        note: dto.note.trim(),
        occurredAt,
        actorId,
      },
    });
  }

  async findSafetyIncidents(
    productionBatchId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const batch = await this.prisma.productionBatch.findFirst({
      where: { id: productionBatchId, factoryId },
      select: { id: true },
    });
    if (!batch) throw new NotFoundException('Production batch not found.');
    return this.prisma.productionSafetyIncident.findMany({
      where: { productionBatchId, factoryId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      include: { actor: { select: { id: true, name: true } } },
    });
  }
}

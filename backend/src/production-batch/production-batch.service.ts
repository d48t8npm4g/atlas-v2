import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  CoaStatus,
  FinishedProductStatus,
  Prisma,
  ProductionBatchStatus,
  ProductionDowntimeReason,
  ProductionStageEventType,
  ProductionStageStatus,
} from '../generated/prisma/client.js';

import { PrismaService } from '../prisma/prisma.service.js';
import {
  normalizePagination,
  resolveCurrentPage,
} from '../shared/pagination.js';
import {
  addQuantities,
  quantityIsLessThan,
  quantitySumExceeds,
  subtractQuantities,
} from '../shared/quantity.js';
import {
  normalizeOptionalText,
  normalizeSearchTerm,
} from '../shared/search.js';
import { parseUtcDateOnlyBoundary } from '../shared/date-range.js';
import { isCoaExpired } from '../coa/coa-expiry.js';
import { resolveReleaseStatus } from '../coa/release-status.js';
import { CreateProductionBatchDto } from './dto/create-production-batch.dto.js';
import { CreateProductionStageDto } from './dto/create-production-stage.dto.js';
import {
  calculateProductionStageTiming,
  toJsonSafeProductionStageEvents,
} from './stage-timing.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';
import { snapshotRawMaterialCost } from './production-batch-cost.service.js';

function parseBatchDate(value: unknown, endExclusive = false) {
  return parseUtcDateOnlyBoundary(value, endExclusive, {
    format: 'Production dates must use YYYY-MM-DD format.',
    invalid: 'Invalid production date.',
  });
}

function parseBatchTimestamp(value: unknown) {
  const timestamp = normalizeOptionalText(value, 'Production timestamp');
  if (!timestamp) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(timestamp)) {
    throw new BadRequestException(
      'Production timestamps must use ISO 8601 UTC format.',
    );
  }

  const parsed = new Date(timestamp);
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString() !== timestamp
  ) {
    throw new BadRequestException('Invalid production timestamp.');
  }
  return parsed;
}

function normalizeTimeZone(value: unknown) {
  let timeZone: string;
  try {
    timeZone = normalizeOptionalText(value, 'Production time zone') || 'UTC';
  } catch {
    throw new BadRequestException('Production time zone is invalid.');
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format();
  } catch {
    throw new BadRequestException('Production time zone is invalid.');
  }
  return timeZone;
}

function parseSafeCount(value: string) {
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new InternalServerErrorException(
      'Production dashboard aggregate exceeds supported numeric bounds.',
    );
  }
  return count;
}

@Injectable()
export class ProductionBatchService {
  constructor(private readonly prisma: PrismaService) {}

  async findStages(productionBatchId: string, factoryId = DEFAULT_FACTORY_ID) {
    const batch = await this.prisma.productionBatch.findFirst({
      where: { id: productionBatchId, factoryId },
      select: {
        id: true,
        status: true,
        stages: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          include: { events: { orderBy: { ledgerSequence: 'asc' } } },
        },
      },
    });
    if (!batch) throw new NotFoundException('Production batch not found.');
    return {
      data: batch.stages.map((stage) => ({
        ...stage,
        events: toJsonSafeProductionStageEvents(stage.events),
        timing: calculateProductionStageTiming(
          stage.events,
          stage.targetMinutes,
        ),
      })),
    };
  }

  async createStage(
    productionBatchId: string,
    dto: CreateProductionStageDto,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const stageCode = dto.stageCode.trim().replace(/\s+/g, '_').toUpperCase();
    const stageName = dto.stageName.trim();
    if (!/^[A-Z0-9_-]{1,40}$/.test(stageCode) || !stageName) {
      throw new BadRequestException('Stage code or name is invalid.');
    }
    if (
      dto.targetMinutes !== undefined &&
      dto.targetMinutes !== null &&
      (!Number.isSafeInteger(dto.targetMinutes) ||
        dto.targetMinutes < 1 ||
        dto.targetMinutes > 100000)
    ) {
      throw new BadRequestException('Stage target minutes are invalid.');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockBatchForUpdate(tx, productionBatchId, factoryId);
        const batch = await tx.productionBatch.findFirst({
          where: { id: productionBatchId, factoryId },
          select: { id: true, status: true },
        });
        if (!batch) throw new NotFoundException('Production batch not found.');
        if (batch.status !== ProductionBatchStatus.IN_PROGRESS) {
          throw new ConflictException(
            'Production stages can be planned only while the batch is in progress.',
          );
        }
        return tx.productionBatchStage.create({
          data: {
            productionBatchId,
            stageCode,
            stageName,
            targetMinutes: dto.targetMinutes ?? null,
          },
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'A production stage with this code already exists in the batch.',
        );
      }
      throw error;
    }
  }

  async deletePlannedStage(
    productionBatchId: string,
    stageId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockBatchForUpdate(tx, productionBatchId, factoryId);
      const batch = await tx.productionBatch.findFirst({
        where: { id: productionBatchId, factoryId },
        select: { id: true },
      });
      if (!batch) throw new NotFoundException('Production batch not found.');
      const stage = await tx.productionBatchStage.findFirst({
        where: { id: stageId, productionBatchId },
      });
      if (!stage) throw new NotFoundException('Production stage not found.');
      if (stage.status !== ProductionStageStatus.PLANNED) {
        throw new ConflictException(
          'Only a stage that has not started can be removed.',
        );
      }
      return tx.productionBatchStage.delete({ where: { id: stageId } });
    });
  }

  async decideFinishedProductQuality(
    productionBatchId: string,
    qualityStatus: FinishedProductStatus,
    note: string,
    actorId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const normalizedNote = note.trim();
    if (!normalizedNote || normalizedNote.length > 500) {
      throw new BadRequestException(
        'A quality decision note between 1 and 500 characters is required.',
      );
    }
    if (
      qualityStatus !== FinishedProductStatus.AVAILABLE &&
      qualityStatus !== FinishedProductStatus.REJECTED
    ) {
      throw new BadRequestException(
        'Choose either quality release or rejection for the finished product lot.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockBatchForUpdate(tx, productionBatchId, factoryId);
      const batch = await tx.productionBatch.findFirst({
        where: { id: productionBatchId, factoryId },
        select: { id: true },
      });
      if (!batch) throw new NotFoundException('Production batch not found.');

      const lot = await tx.finishedProductLot.findFirst({
        where: { productionBatchId, factoryId },
        select: {
          id: true,
          qualityStatus: true,
          quantityProduced: true,
          unit: true,
          updatedAt: true,
        },
      });
      if (!lot) throw new NotFoundException('Finished product lot not found.');
      if (lot.qualityStatus !== FinishedProductStatus.QUARANTINE) {
        throw new ConflictException(
          'A finished product lot quality decision has already been recorded.',
        );
      }

      const decidedAt = new Date(
        Math.max(Date.now(), lot.updatedAt.getTime() + 1),
      );
      const qualityEvent = await tx.finishedProductQualityEvent.create({
        data: {
          lotId: lot.id,
          fromStatus: lot.qualityStatus,
          toStatus: qualityStatus,
          note: normalizedNote,
          actorId,
          createdAt: decidedAt,
        },
      });
      if (qualityStatus === FinishedProductStatus.AVAILABLE) {
        await tx.finishedProductStockMovement.create({
          data: {
            factoryId,
            lotId: lot.id,
            qualityEventId: qualityEvent.id,
            idempotencyKey: `finished-product-release:${qualityEvent.id}`,
            movementType: 'QUALITY_RELEASE',
            quantity: lot.quantityProduced,
            unit: lot.unit,
            balanceBefore: 0,
            balanceAfter: lot.quantityProduced,
            actorId,
            note: normalizedNote,
            createdAt: decidedAt,
          },
        });
      }
      const updatedLot = await tx.finishedProductLot.findFirst({
        where: { id: lot.id, factoryId },
        include: {
          qualityEvents: {
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            include: {
              actor: { select: { id: true, name: true, email: true } },
            },
          },
          stockMovements: {
            orderBy: { ledgerSequence: 'desc' },
            select: {
              id: true,
              movementType: true,
              quantity: true,
              unit: true,
              balanceBefore: true,
              balanceAfter: true,
              actorId: true,
              note: true,
              createdAt: true,
            },
          },
        },
      });
      if (!updatedLot) {
        throw new NotFoundException('Finished product lot not found.');
      }
      return updatedLot;
    });
  }

  async startStage(
    productionBatchId: string,
    stageId: string,
    actorId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    return this.transitionStage(
      productionBatchId,
      stageId,
      ProductionStageEventType.START,
      actorId,
      factoryId,
    );
  }

  async pauseStage(
    productionBatchId: string,
    stageId: string,
    actorId: string,
    downtimeReason: ProductionDowntimeReason,
    note?: string | null,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    return this.transitionStage(
      productionBatchId,
      stageId,
      ProductionStageEventType.PAUSE,
      actorId,
      factoryId,
      downtimeReason,
      note,
    );
  }

  async resumeStage(
    productionBatchId: string,
    stageId: string,
    actorId: string,
    note?: string | null,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    return this.transitionStage(
      productionBatchId,
      stageId,
      ProductionStageEventType.RESUME,
      actorId,
      factoryId,
      undefined,
      note,
    );
  }

  async completeStage(
    productionBatchId: string,
    stageId: string,
    actorId: string,
    note?: string | null,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    return this.transitionStage(
      productionBatchId,
      stageId,
      ProductionStageEventType.COMPLETE,
      actorId,
      factoryId,
      undefined,
      note,
    );
  }

  async getStagePerformance(
    from?: string,
    to?: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const fromDate = parseBatchDate(from);
    const toDateExclusive = parseBatchDate(to, true);
    if (fromDate && toDateExclusive && fromDate >= toDateExclusive) {
      throw new BadRequestException(
        'Start date must be on or before end date.',
      );
    }
    const completedDateFilter = Prisma.sql`
      ${fromDate ? Prisma.sql`AND stage."completedAt" >= ${fromDate}` : Prisma.empty}
      ${toDateExclusive ? Prisma.sql`AND stage."completedAt" < ${toDateExclusive}` : Prisma.empty}
    `;
    const rows = await this.prisma.$queryRaw<
      Array<{
        stageCode: string;
        stageName: string;
        completedCount: string;
        averageActiveMinutes: string | null;
        averageTargetMinutes: string | null;
        averageDowntimeMinutes: string | null;
      }>
    >(Prisma.sql`
      WITH completed_stages AS MATERIALIZED (
        SELECT stage."id", stage."stageCode", stage."stageName", stage."targetMinutes"
        FROM "ProductionBatchStage" stage
        JOIN "ProductionBatch" batch ON batch."id" = stage."productionBatchId"
        WHERE batch."factoryId" = ${factoryId}
          AND stage."status" = 'COMPLETED'::"ProductionStageStatus"
          ${completedDateFilter}
      ), event_spans AS (
        SELECT event."stageId", event."eventType"::text AS "eventType",
          event."occurredAt",
          LEAD(event."occurredAt") OVER (
            PARTITION BY event."stageId" ORDER BY event."ledgerSequence"
          ) AS "nextAt"
        FROM "ProductionStageEvent" event
        JOIN completed_stages stage ON stage."id" = event."stageId"
      ), stage_durations AS (
        SELECT "stageId",
          COALESCE(SUM(EXTRACT(EPOCH FROM ("nextAt" - "occurredAt")))
            FILTER (WHERE "eventType" IN ('START', 'RESUME')), 0) AS "activeSeconds",
          COALESCE(SUM(EXTRACT(EPOCH FROM ("nextAt" - "occurredAt")))
            FILTER (WHERE "eventType" = 'PAUSE'), 0) AS "downtimeSeconds"
        FROM event_spans
        GROUP BY "stageId"
      )
      SELECT stage."stageCode", stage."stageName",
        COUNT(*)::text AS "completedCount",
        (AVG(duration."activeSeconds") / 60.0)::text AS "averageActiveMinutes",
        AVG(stage."targetMinutes")::text AS "averageTargetMinutes",
        (AVG(duration."downtimeSeconds") / 60.0)::text AS "averageDowntimeMinutes"
      FROM completed_stages stage
      JOIN stage_durations duration ON duration."stageId" = stage."id"
      GROUP BY stage."stageCode", stage."stageName"
      ORDER BY stage."stageName", stage."stageCode"
    `);
    return rows.map((row) => ({
      stageCode: row.stageCode,
      stageName: row.stageName,
      completedCount: parseSafeCount(row.completedCount),
      averageActiveMinutes:
        row.averageActiveMinutes === null
          ? null
          : Number(row.averageActiveMinutes),
      averageTargetMinutes:
        row.averageTargetMinutes === null
          ? null
          : Number(row.averageTargetMinutes),
      averageDowntimeMinutes:
        row.averageDowntimeMinutes === null
          ? null
          : Number(row.averageDowntimeMinutes),
    }));
  }

  async findAll({
    factoryId = DEFAULT_FACTORY_ID,
    page,
    limit,
    search,
    status,
    createdFrom,
    createdTo,
    completedFrom,
    completedTo,
  }: {
    factoryId?: string;
    page?: string | number;
    limit?: string | number;
    search?: string;
    status?: string;
    createdFrom?: string;
    createdTo?: string;
    completedFrom?: string;
    completedTo?: string;
  } = {}) {
    const { requestedPage, pageSize } = normalizePagination(page, limit);

    const term = normalizeSearchTerm(search);
    if (
      status &&
      !Object.values(ProductionBatchStatus).includes(
        status as ProductionBatchStatus,
      )
    ) {
      throw new BadRequestException('Production batch status is invalid.');
    }

    const where: Prisma.ProductionBatchWhereInput = { factoryId };
    if (status) where.status = status as ProductionBatchStatus;
    const fromDate = parseBatchDate(createdFrom);
    const toDateExclusive = parseBatchDate(createdTo, true);
    if (fromDate && toDateExclusive && fromDate >= toDateExclusive) {
      throw new BadRequestException(
        'Start date must be on or before end date.',
      );
    }
    if (fromDate || toDateExclusive) {
      where.createdAt = {
        ...(fromDate ? { gte: fromDate } : {}),
        ...(toDateExclusive ? { lt: toDateExclusive } : {}),
      };
    }
    const completionStart = parseBatchTimestamp(completedFrom);
    const completionEnd = parseBatchTimestamp(completedTo);
    if (completionStart && completionEnd && completionStart >= completionEnd) {
      throw new BadRequestException(
        'Completion start must be before completion end.',
      );
    }
    if (completionStart || completionEnd) {
      where.completedAt = {
        ...(completionStart ? { gte: completionStart } : {}),
        ...(completionEnd ? { lt: completionEnd } : {}),
      };
    }
    if (term) {
      where.OR = [
        { batchNo: { contains: term, mode: 'insensitive' } },
        { productName: { contains: term, mode: 'insensitive' } },
        {
          materials: {
            some: {
              rawMaterial: {
                is: {
                  OR: [
                    { lotNo: { contains: term, mode: 'insensitive' } },
                    { name: { contains: term, mode: 'insensitive' } },
                  ],
                },
              },
            },
          },
        },
      ];
    }

    const {
      filteredTotal,
      globalTotal,
      statusCounts,
      totalPages,
      currentPage,
      data,
    } = await this.prisma.$transaction(
      async (transaction) => {
        const [filteredTotal, statusCounts] = await Promise.all([
          transaction.productionBatch.count({ where }),
          transaction.productionBatch.groupBy({
            by: ['status'],
            where: { factoryId },
            _count: { _all: true },
          }),
        ]);
        const globalTotal = statusCounts.reduce(
          (totalCount, entry) => totalCount + entry._count._all,
          0,
        );
        if (
          !Number.isSafeInteger(filteredTotal) ||
          filteredTotal < 0 ||
          !Number.isSafeInteger(globalTotal) ||
          globalTotal < 0
        ) {
          throw new InternalServerErrorException(
            'Production batch aggregate exceeds supported numeric bounds.',
          );
        }
        const totalPages =
          filteredTotal === 0 ? 0 : Math.ceil(filteredTotal / pageSize);
        const currentPage = resolveCurrentPage(
          requestedPage,
          filteredTotal,
          pageSize,
        );
        const data = await transaction.productionBatch.findMany({
          where,
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: {
            materials: {
              include: {
                rawMaterial: {
                  include: {
                    coaDocuments: {
                      take: 1,
                      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                      select: { status: true, expiryDate: true },
                    },
                  },
                },
              },
            },
          },
        });

        return {
          filteredTotal,
          globalTotal,
          statusCounts,
          totalPages,
          currentPage,
          data,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    const countFor = (status: ProductionBatchStatus) =>
      statusCounts.find((entry) => entry.status === status)?._count._all ?? 0;
    const batchesWithCurrentReleaseStatus = data.map((batch) => ({
      ...batch,
      materials: batch.materials.map((batchMaterial) => {
        const { coaDocuments, ...rawMaterial } = batchMaterial.rawMaterial;
        const latestCoa = coaDocuments[0] ?? null;
        const coaStatus = latestCoa?.status ?? CoaStatus.PENDING;
        return {
          ...batchMaterial,
          rawMaterial: {
            ...rawMaterial,
            coaStatus,
            releaseStatus: resolveReleaseStatus(
              coaStatus,
              rawMaterial.analysisStatus,
              latestCoa?.expiryDate ?? null,
              latestCoa !== null,
            ),
          },
        };
      }),
    }));

    return {
      data: batchesWithCurrentReleaseStatus,
      meta: {
        page: currentPage,
        limit: pageSize,
        total: filteredTotal,
        totalPages,
        hasNextPage: currentPage < totalPages,
        hasPreviousPage: currentPage > 1 && filteredTotal > 0,
      },
      summary: {
        total: globalTotal,
        planned: countFor(ProductionBatchStatus.PLANNED),
        inProgress: countFor(ProductionBatchStatus.IN_PROGRESS),
        completed: countFor(ProductionBatchStatus.COMPLETED),
        cancelled: countFor(ProductionBatchStatus.CANCELLED),
      },
    };
  }

  async getDashboardSummary(
    from?: string,
    to?: string,
    requestedTimeZone?: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const rangeStart =
      parseBatchTimestamp(from) ??
      new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const rangeEnd = parseBatchTimestamp(to) ?? new Date();
    if (rangeStart >= rangeEnd) {
      throw new BadRequestException('Dashboard date range is invalid.');
    }
    const timeZone = normalizeTimeZone(requestedTimeZone);
    return this.prisma.$transaction(
      async (transaction) => {
        const [summaryRows, recent, completedByDayRows] = await Promise.all([
          transaction.$queryRaw<
            Array<{
              total: string;
              planned: string;
              inProgress: string;
              completed: string;
              cancelled: string;
            }>
          >`
        SELECT
          COUNT(*)::text AS "total",
          COUNT(*) FILTER (WHERE "status" = 'PLANNED'::"ProductionBatchStatus")::text AS "planned",
          COUNT(*) FILTER (WHERE "status" = 'IN_PROGRESS'::"ProductionBatchStatus")::text AS "inProgress",
          COUNT(*) FILTER (WHERE "status" = 'COMPLETED'::"ProductionBatchStatus")::text AS "completed",
          COUNT(*) FILTER (WHERE "status" = 'CANCELLED'::"ProductionBatchStatus")::text AS "cancelled"
        FROM "ProductionBatch"
        WHERE "factoryId" = ${factoryId}
      `,
          transaction.productionBatch.findMany({
            where: { factoryId },
            take: 5,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: {
              id: true,
              batchNo: true,
              productName: true,
              status: true,
              plannedQuantity: true,
              actualQuantity: true,
              unit: true,
              startedAt: true,
              completedAt: true,
              createdAt: true,
            },
          }),
          transaction.$queryRaw<
            Array<{
              day: string;
              unit: string | null;
              batchCount: string;
              quantityCount: string;
              quantityTotal: string | null;
            }>
          >`
        SELECT
          to_char(
            ("completedAt" AT TIME ZONE ${timeZone})::date::timestamp,
            'YYYY-MM-DD'
          ) AS "day",
          "unit",
          COUNT(*)::text AS "batchCount",
          COUNT("actualQuantity")::text AS "quantityCount",
          SUM("actualQuantity"::numeric)::text AS "quantityTotal"
        FROM "ProductionBatch"
        WHERE "status" = 'COMPLETED'::"ProductionBatchStatus"
          AND "factoryId" = ${factoryId}
          AND "completedAt" >= ${rangeStart}
          AND "completedAt" < ${rangeEnd}
        GROUP BY 1, 2
        ORDER BY 1 ASC, 2 ASC NULLS FIRST
      `,
        ]);

        const summaryRow = summaryRows[0];
        if (!summaryRow) {
          throw new InternalServerErrorException(
            'Production dashboard summary could not be calculated.',
          );
        }
        const summary = {
          total: parseSafeCount(summaryRow.total),
          planned: parseSafeCount(summaryRow.planned),
          inProgress: parseSafeCount(summaryRow.inProgress),
          completed: parseSafeCount(summaryRow.completed),
          cancelled: parseSafeCount(summaryRow.cancelled),
        };
        const statusTotal =
          summary.planned +
          summary.inProgress +
          summary.completed +
          summary.cancelled;
        if (statusTotal !== summary.total) {
          throw new InternalServerErrorException(
            'Production dashboard summary is inconsistent.',
          );
        }

        const completedByDay = completedByDayRows.map((row) => {
          const batchCount = parseSafeCount(row.batchCount);
          const quantityCount = parseSafeCount(row.quantityCount);
          const quantityTotal =
            row.quantityTotal === null ? null : Number(row.quantityTotal);
          if (
            quantityCount > batchCount ||
            (quantityTotal !== null && !Number.isFinite(quantityTotal)) ||
            (quantityCount === 0) !== (quantityTotal === null)
          ) {
            throw new InternalServerErrorException(
              'Production dashboard aggregate exceeds supported numeric bounds.',
            );
          }
          return {
            day: row.day,
            unit: row.unit,
            batchCount,
            quantityCount,
            quantityTotal,
          };
        });
        const completedCountInRange = completedByDay.reduce(
          (totalCount, row) => {
            const nextCount = totalCount + row.batchCount;
            if (!Number.isSafeInteger(nextCount)) {
              throw new InternalServerErrorException(
                'Production dashboard aggregate exceeds supported numeric bounds.',
              );
            }
            return nextCount;
          },
          0,
        );
        if (completedCountInRange > summary.completed) {
          throw new InternalServerErrorException(
            'Production dashboard range summary is inconsistent.',
          );
        }

        return {
          summary,
          recent,
          completedByDay,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async search(query: string, factoryId = DEFAULT_FACTORY_ID) {
    const term = normalizeSearchTerm(query);

    if (!term || term.length < 2) {
      return [];
    }

    return this.prisma.productionBatch.findMany({
      where: {
        factoryId,
        OR: [
          { batchNo: { contains: term, mode: 'insensitive' } },
          { productName: { contains: term, mode: 'insensitive' } },
          {
            materials: {
              some: {
                rawMaterial: {
                  is: {
                    OR: [
                      { lotNo: { contains: term, mode: 'insensitive' } },
                      { name: { contains: term, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            },
          },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 6,
      select: {
        id: true,
        batchNo: true,
        productName: true,
        status: true,
      },
    });
  }

  async findOne(id: string, factoryId = DEFAULT_FACTORY_ID) {
    const batch = await this.prisma.productionBatch.findFirst({
      where: {
        id,
        factoryId,
      },
      include: {
        finishedProductLot: {
          include: {
            qualityEvents: {
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              include: {
                actor: { select: { id: true, name: true, email: true } },
              },
            },
            stockMovements: {
              orderBy: { ledgerSequence: 'desc' },
              select: {
                id: true,
                movementType: true,
                quantity: true,
                unit: true,
                balanceBefore: true,
                balanceAfter: true,
                actorId: true,
                note: true,
                createdAt: true,
              },
            },
            salesInvoiceLines: {
              orderBy: [{ id: 'asc' }],
              include: {
                salesInvoice: {
                  select: {
                    id: true,
                    invoiceNo: true,
                    customerName: true,
                    invoiceDate: true,
                    status: true,
                    postedAt: true,
                  },
                },
                stockMovement: {
                  select: {
                    id: true,
                    movementType: true,
                    quantity: true,
                    balanceBefore: true,
                    balanceAfter: true,
                    createdAt: true,
                  },
                },
                returnLines: {
                  orderBy: [{ id: 'asc' }],
                  include: {
                    salesReturn: {
                      select: { id: true, note: true, createdAt: true },
                    },
                    stockMovement: {
                      select: {
                        id: true,
                        movementType: true,
                        quantity: true,
                        balanceBefore: true,
                        balanceAfter: true,
                        createdAt: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        materials: {
          include: {
            rawMaterial: {
              include: {
                coaDocuments: {
                  take: 1,
                  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                  select: { status: true, expiryDate: true },
                },
              },
            },
          },
        },
      },
    });

    if (!batch) {
      throw new NotFoundException('Production batch not found.');
    }

    return {
      ...batch,
      materials: batch.materials.map((batchMaterial) => {
        const { coaDocuments, ...rawMaterial } = batchMaterial.rawMaterial;
        const latestCoa = coaDocuments[0] ?? null;
        const coaStatus = latestCoa?.status ?? CoaStatus.PENDING;
        return {
          ...batchMaterial,
          rawMaterial: {
            ...rawMaterial,
            coaStatus,
            releaseStatus: resolveReleaseStatus(
              coaStatus,
              rawMaterial.analysisStatus,
              latestCoa?.expiryDate ?? null,
              latestCoa !== null,
            ),
          },
        };
      }),
    };
  }

  async create(dto: CreateProductionBatchDto, factoryId = DEFAULT_FACTORY_ID) {
    const batchNo = dto.batchNo.trim();
    const productName = dto.productName.trim();
    const unit = dto.unit?.trim() || undefined;
    let lineTargetDurationMinutes: number | null = null;

    if (dto.productionLineId) {
      const line = await this.prisma.productionLine.findFirst({
        where: { id: dto.productionLineId, factoryId, isActive: true },
        select: { id: true, targetDurationMinutes: true },
      });
      if (!line) {
        throw new BadRequestException(
          'Choose an active production line in the selected factory.',
        );
      }
      lineTargetDurationMinutes = line.targetDurationMinutes;
    }

    if (!batchNo || !productName) {
      throw new BadRequestException(
        'Batch number and product name are required.',
      );
    }

    const existing = await this.prisma.productionBatch.findFirst({
      where: {
        batchNo,
        factoryId,
      },
    });

    if (existing) {
      throw new ConflictException(
        'A production batch with this batch number already exists.',
      );
    }

    try {
      return await this.prisma.productionBatch.create({
        data: {
          batchNo,
          factoryId,
          productionLineId: dto.productionLineId ?? null,
          targetDurationMinutes: lineTargetDurationMinutes,
          productName,
          plannedQuantity: dto.plannedQuantity ?? null,
          unit: unit ?? null,
          status: ProductionBatchStatus.PLANNED,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'A production batch with this batch number already exists.',
        );
      }

      throw error;
    }
  }

  async updateStatus(
    id: string,
    status: ProductionBatchStatus,
    actualQuantity?: number,
    actualQuantitySourceRef?: string,
    factoryId = DEFAULT_FACTORY_ID,
    actualQuantityUnit?: string,
    actorId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockBatchForUpdate(tx, id, factoryId);
      const batch = await tx.productionBatch.findFirst({
        where: { id, factoryId },
      });

      if (!batch) {
        throw new NotFoundException('Production batch not found.');
      }

      if (
        status === ProductionBatchStatus.COMPLETED ||
        status === ProductionBatchStatus.CANCELLED
      ) {
        const unfinishedStages = await tx.productionBatchStage.count({
          where: {
            productionBatchId: id,
            status: { not: ProductionStageStatus.COMPLETED },
          },
        });
        if (unfinishedStages > 0) {
          throw new ConflictException(
            'Complete or remove every planned production stage before closing the batch.',
          );
        }
      }

      const sourceReference = actualQuantitySourceRef?.trim();
      if (actualQuantitySourceRef !== undefined && !sourceReference) {
        throw new BadRequestException(
          'A source record reference is required when recording historical output.',
        );
      }
      if (sourceReference && sourceReference.length > 500) {
        throw new BadRequestException(
          'Source record reference must be 500 characters or fewer.',
        );
      }

      if (batch.status === status) {
        if (
          status === ProductionBatchStatus.COMPLETED &&
          batch.actualQuantity === null
        ) {
          if (actualQuantity === undefined || actualQuantity === null) {
            if (sourceReference) {
              throw new BadRequestException(
                'Actual quantity is required with a source record reference.',
              );
            }
            return batch;
          }

          if (!Number.isFinite(actualQuantity) || actualQuantity <= 0) {
            throw new BadRequestException(
              'Actual quantity must be greater than zero to complete this production record.',
            );
          }

          if (!sourceReference) {
            throw new BadRequestException(
              'A source record reference is required when recording historical output.',
            );
          }

          const outputUnit = this.resolveFinishedProductUnit(
            batch.unit,
            actualQuantityUnit,
          );
          const updatedBatch = await tx.productionBatch.update({
            where: { id, factoryId },
            data: {
              actualQuantity,
              actualQuantitySourceRef: sourceReference,
              unit: outputUnit,
            },
          });
          const finishedProductLot = await this.createFinishedProductLot(
            tx,
            batch,
            actualQuantity,
            outputUnit,
            sourceReference,
            actorId,
          );
          return { ...updatedBatch, finishedProductLot };
        }

        if (sourceReference) {
          throw new BadRequestException(
            'A source record reference can only be added while recording missing historical output.',
          );
        }

        if (
          status === ProductionBatchStatus.COMPLETED &&
          actualQuantity !== undefined &&
          actualQuantity !== null &&
          actualQuantity !== batch.actualQuantity
        ) {
          throw new ConflictException(
            'Actual quantity has already been recorded and cannot be replaced.',
          );
        }

        return batch;
      }

      if (sourceReference) {
        throw new BadRequestException(
          'A source record reference can only be added while recording missing historical output.',
        );
      }

      const allowedTransitions: Record<
        ProductionBatchStatus,
        ProductionBatchStatus[]
      > = {
        [ProductionBatchStatus.PLANNED]: [
          ProductionBatchStatus.IN_PROGRESS,
          ProductionBatchStatus.CANCELLED,
        ],
        [ProductionBatchStatus.IN_PROGRESS]: [
          ProductionBatchStatus.COMPLETED,
          ProductionBatchStatus.CANCELLED,
        ],
        [ProductionBatchStatus.COMPLETED]: [],
        [ProductionBatchStatus.CANCELLED]: [],
      };

      if (!allowedTransitions[batch.status].includes(status)) {
        throw new BadRequestException(
          `Production batch cannot transition from ${batch.status} to ${status}.`,
        );
      }

      if (
        status === ProductionBatchStatus.COMPLETED &&
        (actualQuantity === undefined ||
          actualQuantity === null ||
          !Number.isFinite(actualQuantity) ||
          actualQuantity <= 0)
      ) {
        throw new BadRequestException(
          'Actual quantity must be greater than zero when completing a production batch.',
        );
      }

      const now = new Date();
      const outputUnit =
        status === ProductionBatchStatus.COMPLETED
          ? this.resolveFinishedProductUnit(batch.unit, actualQuantityUnit)
          : undefined;
      const updatedBatch = await tx.productionBatch.update({
        where: { id, factoryId },
        data: {
          status,
          ...(status === ProductionBatchStatus.IN_PROGRESS
            ? { startedAt: now }
            : {}),
          ...(status === ProductionBatchStatus.COMPLETED
            ? {
                completedAt: now,
                actualQuantity,
                unit: outputUnit,
              }
            : {}),
        },
      });
      if (status !== ProductionBatchStatus.COMPLETED) return updatedBatch;

      const finishedProductLot = await this.createFinishedProductLot(
        tx,
        batch,
        actualQuantity as number,
        outputUnit as string,
        null,
        actorId,
      );
      return { ...updatedBatch, finishedProductLot };
    });
  }

  async addMaterial(
    productionBatchId: string,
    rawMaterialId: string,
    quantityUsed: number,
    unit: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    if (!Number.isFinite(quantityUsed) || quantityUsed <= 0) {
      throw new BadRequestException('Quantity used must be greater than zero.');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockBatchForUpdate(tx, productionBatchId, factoryId);
      const batch = await tx.productionBatch.findFirst({
        where: {
          id: productionBatchId,
          factoryId,
        },
      });

      if (!batch) {
        throw new NotFoundException('Production batch not found.');
      }

      if (
        batch.status === ProductionBatchStatus.COMPLETED ||
        batch.status === ProductionBatchStatus.CANCELLED
      ) {
        throw new BadRequestException(
          'Materials cannot be added to a completed or cancelled batch.',
        );
      }

      // Lock the lot before reading its release status and latest COA so a
      // concurrent COA expiry/status change cannot slip between validation
      // and the stock decrement. Batch mutations take locks in batch -> lot
      // order, matching removeMaterial.
      await this.lockRawMaterialForUpdate(tx, rawMaterialId, factoryId);
      const rawMaterial = await tx.rawMaterial.findFirst({
        where: {
          id: rawMaterialId,
          factoryId,
          archivedAt: null,
        },
      });

      if (!rawMaterial) {
        throw new NotFoundException('Raw material not found.');
      }

      /*
       * IMPORTANT:
       * Aynı raw material lotu aynı production batch'e
       * ikinci kez eklenemez.
       */
      const existingMaterial = await tx.productionBatchMaterial.findUnique({
        where: {
          productionBatchId_rawMaterialId: {
            productionBatchId,
            rawMaterialId,
          },
        },
      });

      if (existingMaterial) {
        throw new BadRequestException(
          `Raw material lot ${rawMaterial.lotNo} is already added to production batch ${batch.batchNo}.`,
        );
      }

      const latestCoa = await tx.coaDocument.findFirst({
        where: { rawMaterialId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { status: true, expiryDate: true },
      });
      if (!latestCoa) {
        throw new BadRequestException(
          `Raw material ${rawMaterial.lotNo} cannot be used because it has no COA document.`,
        );
      }
      if (latestCoa.status !== CoaStatus.APPROVED) {
        throw new BadRequestException(
          `Raw material ${rawMaterial.lotNo} cannot be used because its latest COA is not approved.`,
        );
      }
      if (rawMaterial.analysisStatus !== 'COMPLETED') {
        throw new BadRequestException(
          `Raw material ${rawMaterial.lotNo} cannot be used because its analysis is not complete.`,
        );
      }
      if (isCoaExpired(latestCoa.expiryDate)) {
        throw new BadRequestException(
          `Raw material ${rawMaterial.lotNo} cannot be used because its COA has expired.`,
        );
      }

      if (quantityIsLessThan(rawMaterial.remaining, quantityUsed)) {
        throw new BadRequestException(
          `Insufficient stock. Available: ${rawMaterial.remaining} ${rawMaterial.unit}.`,
        );
      }

      const newRemaining = subtractQuantities(
        rawMaterial.remaining,
        quantityUsed,
      );
      const stockUpdate = await tx.rawMaterial.updateMany({
        where: {
          id: rawMaterialId,
          factoryId,
          archivedAt: null,
          unit,
          quantity: rawMaterial.quantity,
          remaining: rawMaterial.remaining,
          reserved: rawMaterial.reserved,
        },
        data: { remaining: newRemaining },
      });

      if (stockUpdate.count !== 1) {
        const currentRawMaterial = await tx.rawMaterial.findFirst({
          where: {
            id: rawMaterialId,
            factoryId,
          },
        });

        if (!currentRawMaterial) {
          throw new NotFoundException('Raw material not found.');
        }

        if (currentRawMaterial.unit !== unit) {
          throw new BadRequestException(
            `Unit mismatch. Raw material unit is ${currentRawMaterial.unit}, but ${unit} was provided.`,
          );
        }

        if (quantityIsLessThan(currentRawMaterial.remaining, quantityUsed)) {
          throw new BadRequestException(
            `Insufficient stock. Available: ${currentRawMaterial.remaining} ${currentRawMaterial.unit}.`,
          );
        }

        throw new ConflictException(
          'Stock changed while adding this material. Refresh and retry.',
        );
      }

      const updatedRawMaterial = await tx.rawMaterial.findFirst({
        where: {
          id: rawMaterialId,
          factoryId,
        },
      });

      if (!updatedRawMaterial) {
        throw new NotFoundException('Raw material not found.');
      }

      const previousRemaining = rawMaterial.remaining;
      const persistedRemaining = updatedRawMaterial.remaining;
      const usedAt = new Date();
      const costSnapshot = await snapshotRawMaterialCost(tx, {
        rawMaterialId,
        factoryId,
        quantityUsed,
        unit,
        usedAt,
      });

      const material = await tx.productionBatchMaterial.create({
        data: {
          productionBatch: {
            connect: {
              id: productionBatchId,
            },
          },

          rawMaterial: {
            connect: {
              id: rawMaterialId,
            },
          },

          quantityUsed,
          unit,
          ...costSnapshot,
          createdAt: usedAt,
        },

        include: {
          rawMaterial: true,
          productionBatch: true,
        },
      });

      await tx.stockMovement.create({
        data: {
          rawMaterialId,
          type: 'OUT',
          quantity: quantityUsed,
          unit,
          referenceNo: batch.batchNo,
          reason: 'Production batch material usage',
          notes: `Used in production batch ${batch.batchNo} (${batch.productName}).`,
          movementDate: new Date(),
        },
      });

      return {
        ...material,

        stock: {
          previousRemaining,

          used: quantityUsed,

          newRemaining: persistedRemaining,
        },
      };
    });
  }

  async removeMaterial(
    productionBatchId: string,
    rawMaterialId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockBatchForUpdate(tx, productionBatchId, factoryId);
      const batch = await tx.productionBatch.findFirst({
        where: {
          id: productionBatchId,
          factoryId,
        },
      });

      if (!batch) {
        throw new NotFoundException('Production batch not found.');
      }

      if (
        batch.status === ProductionBatchStatus.COMPLETED ||
        batch.status === ProductionBatchStatus.CANCELLED
      ) {
        throw new BadRequestException(
          'Materials cannot be removed from a completed or cancelled batch.',
        );
      }

      const material = await tx.productionBatchMaterial.findUnique({
        where: {
          productionBatchId_rawMaterialId: {
            productionBatchId,
            rawMaterialId,
          },
        },
      });

      if (!material) {
        throw new NotFoundException('Production batch material not found.');
      }

      await this.lockRawMaterialForUpdate(tx, rawMaterialId, factoryId);
      const rawMaterial = await tx.rawMaterial.findFirst({
        where: {
          id: rawMaterialId,
          factoryId,
        },
      });

      if (!rawMaterial) {
        throw new NotFoundException('Raw material not found.');
      }

      if (rawMaterial.unit !== material.unit) {
        throw new BadRequestException(
          'The material unit changed after it was added to this batch.',
        );
      }

      const maxAvailableAfterReturn = subtractQuantities(
        rawMaterial.quantity,
        rawMaterial.reserved,
      );
      const restoredRemaining = addQuantities(
        rawMaterial.remaining,
        material.quantityUsed,
      );
      if (
        !Number.isFinite(maxAvailableAfterReturn) ||
        !Number.isFinite(restoredRemaining) ||
        maxAvailableAfterReturn < 0 ||
        quantitySumExceeds(
          rawMaterial.remaining,
          material.quantityUsed,
          maxAvailableAfterReturn,
        )
      ) {
        throw new BadRequestException(
          'Returning this material would exceed total stock after reservations. Reduce reserved stock or increase the total quantity first.',
        );
      }

      await tx.productionBatchMaterial.delete({
        where: {
          productionBatchId_rawMaterialId: {
            productionBatchId,
            rawMaterialId,
          },
        },
      });

      await tx.stockMovement.create({
        data: {
          rawMaterialId,
          type: 'IN',
          quantity: material.quantityUsed,
          unit: material.unit,
          referenceNo: batch.batchNo,
          reason: 'Production batch material removal',
          notes: `Returned from production batch ${batch.batchNo} (${batch.productName}).`,
          movementDate: new Date(),
        },
      });

      const stockUpdate = await tx.rawMaterial.updateMany({
        where: {
          id: rawMaterialId,
          factoryId,
          archivedAt: null,
          quantity: rawMaterial.quantity,
          unit: material.unit,
          reserved: rawMaterial.reserved,
          remaining: rawMaterial.remaining,
        },
        data: { remaining: restoredRemaining },
      });

      if (stockUpdate.count !== 1) {
        throw new ConflictException(
          'Stock changed while restoring this material. Refresh and retry.',
        );
      }

      const updatedRawMaterial = await tx.rawMaterial.findFirst({
        where: {
          id: rawMaterialId,
          factoryId,
        },
      });

      if (!updatedRawMaterial) {
        throw new NotFoundException('Raw material not found.');
      }

      const newRemaining = updatedRawMaterial.remaining;
      const previousRemaining = rawMaterial.remaining;

      return {
        success: true,

        message:
          'Raw material removed from production batch and stock restored.',

        stock: {
          previousRemaining,

          restored: material.quantityUsed,

          newRemaining,
        },
      };
    });
  }

  private async lockBatchForUpdate(
    tx: Prisma.TransactionClient,
    productionBatchId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ): Promise<void> {
    await tx.$queryRaw`
      SELECT "id"
      FROM "ProductionBatch"
      WHERE "id" = ${productionBatchId}
        AND "factoryId" = ${factoryId}
      FOR UPDATE
    `;
  }

  private resolveFinishedProductUnit(
    batchUnit: string | null,
    requestedUnit?: string,
  ): string {
    const storedUnit = batchUnit?.trim();
    const suppliedUnit = requestedUnit?.trim();
    if (
      storedUnit &&
      suppliedUnit &&
      storedUnit.toLocaleLowerCase('en-US') !==
        suppliedUnit.toLocaleLowerCase('en-US')
    ) {
      throw new BadRequestException(
        'Finished product unit must match the production batch unit.',
      );
    }
    const unit = storedUnit || suppliedUnit;
    if (!unit) {
      throw new BadRequestException(
        'A unit is required to create the finished product lot.',
      );
    }
    if (unit.length > 24) {
      throw new BadRequestException(
        'Finished product unit must be 24 characters or fewer.',
      );
    }
    return unit;
  }

  private async createFinishedProductLot(
    tx: Prisma.TransactionClient,
    batch: {
      id: string;
      factoryId: string;
      batchNo: string;
      productName: string;
    },
    quantityProduced: number,
    unit: string,
    sourceReference: string | null,
    actorId?: string,
  ) {
    try {
      return await tx.finishedProductLot.create({
        data: {
          factoryId: batch.factoryId,
          productionBatchId: batch.id,
          lotNo: batch.batchNo,
          productName: batch.productName,
          quantityProduced,
          unit,
          sourceReference,
          createdById: actorId ?? null,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'A finished product lot already exists for this batch or lot number.',
        );
      }
      throw error;
    }
  }

  private async transitionStage(
    productionBatchId: string,
    stageId: string,
    eventType: ProductionStageEventType,
    actorId: string,
    factoryId: string,
    downtimeReason?: ProductionDowntimeReason,
    note?: string | null,
  ) {
    const normalizedNote = note?.trim() || null;
    if (normalizedNote && normalizedNote.length > 500) {
      throw new BadRequestException(
        'Stage note must be 500 characters or fewer.',
      );
    }
    if (
      eventType === ProductionStageEventType.PAUSE &&
      !Object.values(ProductionDowntimeReason).includes(
        downtimeReason as ProductionDowntimeReason,
      )
    ) {
      throw new BadRequestException(
        'Choose a valid production downtime reason.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await this.lockBatchForUpdate(tx, productionBatchId, factoryId);
      const batch = await tx.productionBatch.findFirst({
        where: { id: productionBatchId, factoryId },
        select: { id: true, status: true },
      });
      if (!batch) throw new NotFoundException('Production batch not found.');
      if (batch.status !== ProductionBatchStatus.IN_PROGRESS) {
        throw new ConflictException(
          'Stages can only be recorded while the production batch is in progress.',
        );
      }

      const stage = await tx.productionBatchStage.findFirst({
        where: { id: stageId, productionBatchId },
      });
      if (!stage) throw new NotFoundException('Production stage not found.');
      const expectedStatus = {
        [ProductionStageEventType.START]: ProductionStageStatus.PLANNED,
        [ProductionStageEventType.PAUSE]: ProductionStageStatus.IN_PROGRESS,
        [ProductionStageEventType.RESUME]: ProductionStageStatus.PAUSED,
        [ProductionStageEventType.COMPLETE]: ProductionStageStatus.IN_PROGRESS,
      }[eventType];
      if (stage.status !== expectedStatus) {
        throw new ConflictException(
          `Cannot record ${eventType} while the stage is ${stage.status}.`,
        );
      }
      if (
        eventType === ProductionStageEventType.START ||
        eventType === ProductionStageEventType.RESUME
      ) {
        const activeStage = await tx.productionBatchStage.findFirst({
          where: {
            productionBatchId,
            status: ProductionStageStatus.IN_PROGRESS,
            id: { not: stageId },
          },
          select: { id: true, stageName: true },
        });
        if (activeStage) {
          throw new ConflictException(
            `Finish or pause stage ${activeStage.stageName} before starting another stage.`,
          );
        }
      }

      const occurredAt = new Date();
      const nextStatus = {
        [ProductionStageEventType.START]: ProductionStageStatus.IN_PROGRESS,
        [ProductionStageEventType.PAUSE]: ProductionStageStatus.PAUSED,
        [ProductionStageEventType.RESUME]: ProductionStageStatus.IN_PROGRESS,
        [ProductionStageEventType.COMPLETE]: ProductionStageStatus.COMPLETED,
      }[eventType];
      const updated = await tx.productionBatchStage.update({
        where: { id: stageId },
        data: {
          status: nextStatus,
          ...(eventType === ProductionStageEventType.START
            ? { startedAt: occurredAt }
            : {}),
          ...(eventType === ProductionStageEventType.COMPLETE
            ? { completedAt: occurredAt }
            : {}),
        },
      });
      await tx.productionStageEvent.create({
        data: {
          stageId,
          eventType,
          downtimeReason:
            eventType === ProductionStageEventType.PAUSE
              ? downtimeReason
              : null,
          note: normalizedNote,
          actorId,
          occurredAt,
        },
      });
      const withEvents = await tx.productionBatchStage.findFirst({
        where: { id: updated.id },
        include: { events: { orderBy: { ledgerSequence: 'asc' } } },
      });
      if (!withEvents) {
        throw new NotFoundException('Production stage not found.');
      }
      return {
        ...withEvents,
        events: toJsonSafeProductionStageEvents(withEvents.events),
        timing: calculateProductionStageTiming(
          withEvents.events,
          withEvents.targetMinutes,
        ),
      };
    });
  }

  private async lockRawMaterialForUpdate(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "RawMaterial"
      WHERE "id" = ${rawMaterialId}
        AND "factoryId" = ${factoryId}
        AND "archivedAt" IS NULL
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Raw material not found.');
    }
  }
}

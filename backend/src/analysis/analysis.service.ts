import {
  BadRequestException,
  InternalServerErrorException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  AnalysisStatus,
  CoaStatus,
  Prisma,
} from '../generated/prisma/client.js';

import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';
import { resolveReleaseStatus } from '../coa/release-status.js';
import { CreateAnalysisDto, UpdateAnalysisDto } from './dto/analysis.dto.js';
import {
  normalizePagination,
  resolveCurrentPage,
} from '../shared/pagination.js';
import {
  normalizeOptionalText,
  normalizeSearchTerm,
} from '../shared/search.js';

const MAX_RESULTS_SIZE_BYTES = 64 * 1024;
const MAX_RESULTS_DEPTH = 32;
const MAX_RESULTS_VALUES = 10_000;

function toSafeCount(value: string): number {
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new InternalServerErrorException(
      'Analysis count is outside the supported range.',
    );
  }
  return count;
}

@Injectable()
export class AnalysisService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    rawMaterialId: string,
    page: unknown = 1,
    limit: unknown = 25,
    searchText?: string,
    statusText?: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const { requestedPage, pageSize } = normalizePagination(page, limit);
    const search = normalizeSearchTerm(searchText);
    const normalizedStatus = normalizeOptionalText(
      statusText,
      'Analysis status',
    )?.toUpperCase();
    if (
      normalizedStatus &&
      !Object.values(AnalysisStatus).includes(
        normalizedStatus as AnalysisStatus,
      )
    ) {
      throw new BadRequestException('Analysis status is invalid.');
    }
    const baseWhere: Prisma.LabAnalysisWhereInput = {
      rawMaterialId,
      ...(search
        ? {
            OR: [
              { analysisNo: { contains: search, mode: 'insensitive' } },
              { laboratory: { contains: search, mode: 'insensitive' } },
              { analyst: { contains: search, mode: 'insensitive' } },
              { resultSummary: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const where: Prisma.LabAnalysisWhereInput = {
      ...baseWhere,
      ...(normalizedStatus
        ? { status: normalizedStatus as AnalysisStatus }
        : {}),
    };
    const searchCondition = search
      ? Prisma.sql`(
          STRPOS(LOWER(COALESCE("analysisNo", '')), LOWER(${search})) > 0 OR
          STRPOS(LOWER(COALESCE("laboratory", '')), LOWER(${search})) > 0 OR
          STRPOS(LOWER(COALESCE("analyst", '')), LOWER(${search})) > 0 OR
          STRPOS(LOWER(COALESCE("resultSummary", '')), LOWER(${search})) > 0 OR
          STRPOS(LOWER(COALESCE("results"::text, '')), LOWER(${search})) > 0
        )`
      : Prisma.sql`TRUE`;
    const statusCondition = normalizedStatus
      ? Prisma.sql`"status" = ${normalizedStatus}::"AnalysisStatus"`
      : Prisma.sql`TRUE`;

    return this.prisma.$transaction(
      async (transaction) => {
        const rawMaterial = await transaction.rawMaterial.findFirst({
          where: { id: rawMaterialId, factoryId, archivedAt: null },
          select: { id: true },
        });
        if (!rawMaterial) {
          throw new NotFoundException('Raw material not found');
        }

        let total: number;
        let summary: {
          total: number;
          waiting: number;
          inProgress: number;
          completed: number;
        };
        if (search) {
          const aggregateRows = await transaction.$queryRaw<
            Array<{
              total: string;
              waiting: string;
              inProgress: string;
              completed: string;
            }>
          >(Prisma.sql`
        SELECT
          COUNT(*) FILTER (WHERE ${searchCondition} AND ${statusCondition})::text AS "total",
          COUNT(*) FILTER (WHERE "status" = 'WAITING'::"AnalysisStatus")::text AS "waiting",
          COUNT(*) FILTER (WHERE "status" = 'IN_PROGRESS'::"AnalysisStatus")::text AS "inProgress",
          COUNT(*) FILTER (WHERE "status" = 'COMPLETED'::"AnalysisStatus")::text AS "completed"
        FROM "LabAnalysis"
        WHERE "rawMaterialId" = ${rawMaterialId}
      `);
          const aggregate = aggregateRows[0];
          if (!aggregate) {
            throw new InternalServerErrorException(
              'Analysis counts could not be loaded.',
            );
          }
          total = toSafeCount(aggregate.total);
          summary = {
            total:
              toSafeCount(aggregate.waiting) +
              toSafeCount(aggregate.inProgress) +
              toSafeCount(aggregate.completed),
            waiting: toSafeCount(aggregate.waiting),
            inProgress: toSafeCount(aggregate.inProgress),
            completed: toSafeCount(aggregate.completed),
          };
        } else {
          const [count, groups] = await Promise.all([
            transaction.labAnalysis.count({ where }),
            transaction.labAnalysis.groupBy({
              by: ['status'],
              where: { rawMaterialId },
              _count: { _all: true },
            }),
          ]);
          total = count;
          const countFor = (status: AnalysisStatus) =>
            groups.find((entry) => entry.status === status)?._count._all ?? 0;
          summary = {
            total: groups.reduce((sum, entry) => sum + entry._count._all, 0),
            waiting: countFor(AnalysisStatus.WAITING),
            inProgress: countFor(AnalysisStatus.IN_PROGRESS),
            completed: countFor(AnalysisStatus.COMPLETED),
          };
        }
        const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
        const currentPage = resolveCurrentPage(requestedPage, total, pageSize);
        let data: Awaited<ReturnType<typeof transaction.labAnalysis.findMany>>;
        if (search) {
          const matchingIds = await transaction.$queryRaw<
            Array<{ id: string }>
          >(
            Prisma.sql`
          SELECT "id"
          FROM "LabAnalysis"
          WHERE "rawMaterialId" = ${rawMaterialId}
            AND ${searchCondition}
            AND ${statusCondition}
          ORDER BY "createdAt" DESC, "id" DESC
          LIMIT ${pageSize}
          OFFSET ${(currentPage - 1) * pageSize}
        `,
          );
          data = await transaction.labAnalysis.findMany({
            where: {
              rawMaterialId,
              id: { in: matchingIds.map(({ id }) => id) },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          });
        } else {
          data = await transaction.labAnalysis.findMany({
            where,
            skip: (currentPage - 1) * pageSize,
            take: pageSize,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          });
        }

        return {
          data,
          meta: {
            page: currentPage,
            limit: pageSize,
            total,
            totalPages,
            hasNextPage: currentPage < totalPages,
            hasPreviousPage: currentPage > 1 && total > 0,
          },
          summary,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async findOne(
    rawMaterialId: string,
    analysisId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.ensureRawMaterialExists(rawMaterialId, factoryId);

    const analysis = await this.prisma.labAnalysis.findFirst({
      where: {
        id: analysisId,
        rawMaterialId,
      },
    });

    if (!analysis) {
      throw new NotFoundException('Analysis not found');
    }

    return analysis;
  }

  async create(
    rawMaterialId: string,
    dto: CreateAnalysisDto,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    this.assertResultsSize(dto.results);
    await this.ensureRawMaterialExists(rawMaterialId, factoryId);

    return this.prisma.$transaction(async (tx) => {
      await this.lockRawMaterial(tx, rawMaterialId, factoryId);
      const analysis = await tx.labAnalysis.create({
        data: {
          rawMaterialId,
          analysisNo: dto.analysisNo || null,
          laboratory: dto.laboratory || null,
          analyst: dto.analyst || null,
          analysisDate: dto.analysisDate ? new Date(dto.analysisDate) : null,
          resultSummary: dto.resultSummary || null,
          results: dto.results ?? undefined,
          status: AnalysisStatus.WAITING,
        },
      });

      await this.syncRawMaterialStatus(tx, rawMaterialId, factoryId);
      return analysis;
    });
  }

  async update(
    rawMaterialId: string,
    analysisId: string,
    dto: UpdateAnalysisDto,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    this.assertResultsSize(dto.results);
    await this.findOne(rawMaterialId, analysisId, factoryId);

    return this.prisma.$transaction(async (tx) => {
      await this.lockRawMaterial(tx, rawMaterialId, factoryId);
      const current = await tx.labAnalysis.findFirst({
        where: { id: analysisId, rawMaterialId },
      });
      if (!current) {
        throw new NotFoundException('Analysis not found');
      }

      return tx.labAnalysis.update({
        where: { id: current.id },
        data: {
          analysisNo:
            dto.analysisNo !== undefined ? dto.analysisNo || null : undefined,
          laboratory:
            dto.laboratory !== undefined ? dto.laboratory || null : undefined,
          analyst: dto.analyst !== undefined ? dto.analyst || null : undefined,
          analysisDate:
            dto.analysisDate !== undefined
              ? dto.analysisDate
                ? new Date(dto.analysisDate)
                : null
              : undefined,
          resultSummary:
            dto.resultSummary !== undefined
              ? dto.resultSummary || null
              : undefined,
          results:
            dto.results === undefined
              ? undefined
              : dto.results === null
                ? Prisma.DbNull
                : dto.results,
        },
      });
    });
  }

  async updateStatus(
    rawMaterialId: string,
    analysisId: string,
    status: AnalysisStatus,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.findOne(rawMaterialId, analysisId, factoryId);

    return this.prisma.$transaction(async (tx) => {
      await this.lockRawMaterial(tx, rawMaterialId, factoryId);
      const current = await tx.labAnalysis.findFirst({
        where: { id: analysisId, rawMaterialId },
      });
      if (!current) {
        throw new NotFoundException('Analysis not found');
      }
      const analysis = await tx.labAnalysis.update({
        where: { id: current.id },
        data: {
          status,
          completedAt: status === AnalysisStatus.COMPLETED ? new Date() : null,
        },
      });

      await this.syncRawMaterialStatus(tx, rawMaterialId, factoryId);
      return analysis;
    });
  }

  async remove(
    rawMaterialId: string,
    analysisId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.findOne(rawMaterialId, analysisId, factoryId);

    await this.prisma.$transaction(async (tx) => {
      await this.lockRawMaterial(tx, rawMaterialId, factoryId);
      const current = await tx.labAnalysis.findFirst({
        where: { id: analysisId, rawMaterialId },
      });
      if (!current) {
        throw new NotFoundException('Analysis not found');
      }
      await tx.labAnalysis.delete({
        where: {
          id: current.id,
        },
      });

      await this.syncRawMaterialStatus(tx, rawMaterialId, factoryId);
    });

    return {
      success: true,
      message: 'Analysis deleted successfully',
    };
  }

  private async syncRawMaterialStatus(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
    factoryId: string,
  ): Promise<void> {
    const [latestAnalysis, rawMaterial, latestCoa] = await Promise.all([
      tx.labAnalysis.findFirst({
        where: {
          rawMaterialId,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          status: true,
        },
      }),
      tx.rawMaterial.findFirst({
        where: { id: rawMaterialId, factoryId },
        select: { id: true },
      }),
      tx.coaDocument.findFirst({
        where: { rawMaterialId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { status: true, expiryDate: true },
      }),
    ]);

    if (!rawMaterial) {
      throw new NotFoundException('Raw material not found');
    }

    const coaStatus = latestCoa?.status ?? CoaStatus.PENDING;
    const analysisStatus = latestAnalysis?.status ?? AnalysisStatus.WAITING;
    const releaseStatus = resolveReleaseStatus(
      coaStatus,
      analysisStatus,
      latestCoa?.expiryDate ?? null,
      latestCoa !== null,
    );

    await tx.rawMaterial.update({
      where: { id: rawMaterialId, factoryId },
      data: {
        coaStatus,
        analysisStatus,
        releaseStatus,
      },
    });
  }

  private async lockRawMaterial(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
    factoryId: string,
  ): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "RawMaterial"
      WHERE "id" = ${rawMaterialId} AND "factoryId" = ${factoryId} AND "archivedAt" IS NULL
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Raw material not found');
    }
  }

  private assertResultsSize(
    results: Prisma.InputJsonValue | null | undefined,
  ): void {
    if (results === undefined || results === null) return;

    const pending: Array<{ value: unknown; depth: number }> = [
      { value: results, depth: 0 },
    ];
    let valueCount = 0;

    while (pending.length > 0) {
      const current = pending.pop()!;
      valueCount += 1;

      if (
        current.depth > MAX_RESULTS_DEPTH ||
        valueCount > MAX_RESULTS_VALUES
      ) {
        throw new BadRequestException(
          'Analysis results must contain no more than 32 nested levels or 10,000 values.',
        );
      }

      if (
        typeof current.value === 'number' &&
        !Number.isFinite(current.value)
      ) {
        throw new BadRequestException(
          'Analysis results cannot contain non-finite numbers.',
        );
      }

      if (typeof current.value === 'object' && current.value !== null) {
        for (const child of Object.values(current.value)) {
          pending.push({ value: child, depth: current.depth + 1 });
        }
      }
    }

    let serializedResults: string | undefined;
    try {
      serializedResults = JSON.stringify(results);
    } catch {
      throw new BadRequestException(
        'Analysis results could not be serialized as JSON.',
      );
    }

    if (
      typeof serializedResults !== 'string' ||
      Buffer.byteLength(serializedResults, 'utf8') > MAX_RESULTS_SIZE_BYTES
    ) {
      throw new BadRequestException(
        'Analysis results must be 64 KB or smaller.',
      );
    }
  }

  private async ensureRawMaterialExists(
    rawMaterialId: string,
    factoryId: string,
  ) {
    const rawMaterial = await this.prisma.rawMaterial.findFirst({
      where: {
        id: rawMaterialId,
        factoryId,
        archivedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (!rawMaterial) {
      throw new NotFoundException('Raw material not found');
    }

    return rawMaterial;
  }
}

import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AnalysisStatus,
  CoaStatus,
  MaterialReleaseStatus,
  ProductionBatchStatus,
  Prisma,
} from '../generated/prisma/client.js';

import { PrismaService } from '../prisma/prisma.service.js';
import {
  normalizePagination,
  resolveCurrentPage,
} from '../shared/pagination.js';
import { quantitySumExceeds } from '../shared/quantity.js';
import { normalizeSearchTerm } from '../shared/search.js';
import { resolveReleaseStatus } from '../coa/release-status.js';
import { CreateRawMaterialDto } from './dto/create-raw-material.dto.js';
import { UpdateRawMaterialDto } from './dto/update-raw-material.dto.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';

const LOW_STOCK_THRESHOLD = 20;

function parseSafeCount(value: string): number {
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new InternalServerErrorException(
      'Raw material dashboard aggregate exceeds supported numeric bounds.',
    );
  }
  return count;
}

interface FindAllRawMaterialsParams {
  factoryId?: string;
  search?: string;
  supplier?: string;
  warehouse?: string;
  coaStatus?: string;
  analysisStatus?: string;
  releaseStatus?: string;
  coaExpiry?: string;
  lowStock?: string;
  page?: string | number;
  limit?: string | number;
}

@Injectable()
export class RawMaterialService {
  constructor(private prisma: PrismaService) {}

  async search(query?: string, factoryId = DEFAULT_FACTORY_ID) {
    const term = normalizeSearchTerm(query, 'Raw material search');
    if (!term || term.length < 2) return [];

    return this.prisma.rawMaterial.findMany({
      where: {
        factoryId,
        archivedAt: null,
        OR: [
          { name: { contains: term, mode: 'insensitive' } },
          { supplier: { contains: term, mode: 'insensitive' } },
          { lotNo: { contains: term, mode: 'insensitive' } },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 6,
      select: {
        id: true,
        name: true,
        lotNo: true,
        supplier: true,
        remaining: true,
        unit: true,
      },
    });
  }

  async findAll({
    factoryId = DEFAULT_FACTORY_ID,
    search,
    supplier,
    warehouse,
    coaStatus,
    analysisStatus,
    releaseStatus,
    coaExpiry,
    lowStock,
    page,
    limit,
  }: FindAllRawMaterialsParams = {}) {
    const { requestedPage, pageSize } = normalizePagination(page, limit);

    const trimmedSearch = normalizeSearchTerm(search);

    const where: Prisma.RawMaterialWhereInput = {
      factoryId,
      archivedAt: null,
    };

    /*
     * Search
     *
     * Material name
     * Supplier
     * Lot number
     */
    if (trimmedSearch) {
      where.OR = [
        {
          name: {
            contains: trimmedSearch,
            mode: 'insensitive',
          },
        },
        {
          supplier: {
            contains: trimmedSearch,
            mode: 'insensitive',
          },
        },
        {
          lotNo: {
            contains: trimmedSearch,
            mode: 'insensitive',
          },
        },
      ];
    }

    /*
     * Supplier filter
     */
    if (supplier?.trim()) {
      where.supplier = supplier.trim();
    }

    /*
     * Warehouse filter
     */
    if (warehouse?.trim()) {
      where.warehouse = warehouse.trim();
    }

    /*
     * Analysis filter
     */
    if (
      analysisStatus &&
      Object.values(AnalysisStatus).includes(analysisStatus as AnalysisStatus)
    ) {
      where.analysisStatus = analysisStatus as AnalysisStatus;
    }

    if (lowStock === 'true') {
      where.remaining = { lte: LOW_STOCK_THRESHOLD };
    }

    const dataSnapshot = await this.prisma.$transaction(
      async (transaction) => {
        const now = new Date();
        const todayStart = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
        );
        const expiresSoonBefore = new Date(
          todayStart.getTime() + 31 * 86_400_000,
        );
        const latestCoaFilters: Prisma.Sql[] = [];

        if (
          coaStatus &&
          Object.values(CoaStatus).includes(coaStatus as CoaStatus)
        ) {
          latestCoaFilters.push(
            Prisma.sql`COALESCE(latest_coa."status"::text, 'PENDING') = ${coaStatus}`,
          );
        }

        if (
          releaseStatus &&
          Object.values(MaterialReleaseStatus).includes(
            releaseStatus as MaterialReleaseStatus,
          )
        ) {
          latestCoaFilters.push(Prisma.sql`
            CASE
              WHEN latest_coa."status"::text = 'REJECTED' THEN 'REJECTED'
              WHEN latest_coa."status"::text = 'APPROVED'
                AND rm."analysisStatus"::text = 'COMPLETED'
                AND (
                  latest_coa."expiryDate" IS NULL
                  OR latest_coa."expiryDate" >= ${todayStart}
                ) THEN 'AVAILABLE'
              ELSE 'QUARANTINE'
            END = ${releaseStatus}
          `);
        }

        if (
          coaExpiry === 'EXPIRED' ||
          coaExpiry === 'EXPIRING_SOON' ||
          coaExpiry === 'MISSING_EXPIRY'
        ) {
          if (coaExpiry === 'EXPIRED') {
            latestCoaFilters.push(
              Prisma.sql`latest_coa."expiryDate" IS NOT NULL AND latest_coa."expiryDate" < ${todayStart}`,
            );
          } else if (coaExpiry === 'EXPIRING_SOON') {
            latestCoaFilters.push(Prisma.sql`
              latest_coa."expiryDate" >= ${todayStart}
              AND latest_coa."expiryDate" < ${expiresSoonBefore}
            `);
          } else {
            latestCoaFilters.push(
              Prisma.sql`latest_coa."id" IS NOT NULL AND latest_coa."expiryDate" IS NULL`,
            );
          }
        }

        if (latestCoaFilters.length > 0) {
          const matchingRows = await transaction.$queryRaw<
            Array<{ id: string }>
          >(Prisma.sql`
            SELECT rm."id" AS "id"
            FROM "RawMaterial" AS rm
            LEFT JOIN LATERAL (
              SELECT coa."id", coa."status", coa."expiryDate"
              FROM "CoaDocument" AS coa
              WHERE coa."rawMaterialId" = rm."id"
              ORDER BY coa."createdAt" DESC, coa."id" DESC
              LIMIT 1
            ) AS latest_coa ON TRUE
            WHERE rm."archivedAt" IS NULL
              AND rm."factoryId" = ${factoryId}
              AND ${Prisma.join(latestCoaFilters, ' AND ')}
          `);
          where.id = { in: matchingRows.map(({ id }) => id) };
        }

        const total = await transaction.rawMaterial.count({ where });
        const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
        const currentPage = resolveCurrentPage(requestedPage, total, pageSize);
        const rows = await transaction.rawMaterial.findMany({
          where,
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: {
            coaDocuments: {
              take: 1,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: { status: true, expiryDate: true },
            },
          },
        });
        const data = rows.map(({ coaDocuments, ...material }) => {
          const latestCoa = coaDocuments[0] ?? null;
          const coaStatus = latestCoa?.status ?? CoaStatus.PENDING;
          return {
            ...material,
            coaStatus,
            releaseStatus: resolveReleaseStatus(
              coaStatus,
              material.analysisStatus,
              latestCoa?.expiryDate ?? null,
              latestCoa !== null,
            ),
            latestCoa,
          };
        });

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
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return dataSnapshot;
  }

  async getFilterOptions(factoryId = DEFAULT_FACTORY_ID) {
    const options = await this.prisma.$queryRaw<
      Array<{ kind: string; value: string }>
    >`
      WITH active_materials AS MATERIALIZED (
        SELECT "supplier", "warehouse"
        FROM "RawMaterial"
        WHERE "archivedAt" IS NULL AND "factoryId" = ${factoryId}
      )
      SELECT option."kind", BTRIM(option."value") AS "value"
      FROM active_materials
      CROSS JOIN LATERAL (
        VALUES
          ('supplier'::text, "supplier"),
          ('warehouse'::text, "warehouse")
      ) AS option("kind", "value")
      WHERE BTRIM(option."value") <> ''
      GROUP BY option."kind", BTRIM(option."value")
      ORDER BY option."kind" ASC, BTRIM(option."value") ASC
    `;

    return {
      suppliers: options
        .filter(({ kind }) => kind === 'supplier')
        .map(({ value }) => value),
      warehouses: options
        .filter(({ kind }) => kind === 'warehouse')
        .map(({ value }) => value),
      coaStatuses: Object.values(CoaStatus),
      analysisStatuses: Object.values(AnalysisStatus),
    };
  }

  async findOne(id: string, factoryId = DEFAULT_FACTORY_ID) {
    const rawMaterial = await this.prisma.rawMaterial.findFirst({
      where: {
        id,
        factoryId,
        archivedAt: null,
      },
      include: {
        coaDocuments: {
          take: 1,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { status: true, expiryDate: true },
        },
      },
    });

    if (!rawMaterial) {
      throw new NotFoundException('Raw material not found.');
    }

    const { coaDocuments, ...material } = rawMaterial;
    const latestCoa = coaDocuments[0] ?? null;
    const coaStatus = latestCoa?.status ?? CoaStatus.PENDING;
    return {
      ...material,
      coaStatus,
      releaseStatus: resolveReleaseStatus(
        coaStatus,
        material.analysisStatus,
        latestCoa?.expiryDate ?? null,
        latestCoa !== null,
      ),
      latestCoa,
    };
  }

  async getTraceability(
    id: string,
    factoryId = DEFAULT_FACTORY_ID,
    page?: string | number,
    limit?: string | number,
  ) {
    const { requestedPage, pageSize } = normalizePagination(page, limit);
    const where = { rawMaterialId: id };
    return this.prisma.$transaction(
      async (transaction) => {
        const rawMaterial = await transaction.rawMaterial.findFirst({
          where: { id, factoryId, archivedAt: null },
          select: { id: true },
        });
        if (!rawMaterial) {
          throw new NotFoundException('Raw material not found.');
        }

        const total = await transaction.productionBatchMaterial.count({
          where,
        });
        const totalPages = Math.ceil(total / pageSize);
        const currentPage = resolveCurrentPage(requestedPage, total, pageSize);
        const data = await transaction.productionBatchMaterial.findMany({
          where,
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            quantityUsed: true,
            unit: true,
            createdAt: true,
            productionBatch: {
              select: {
                id: true,
                batchNo: true,
                productName: true,
                status: true,
                completedAt: true,
              },
            },
          },
        });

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
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async create(dto: CreateRawMaterialDto, factoryId = DEFAULT_FACTORY_ID) {
    this.validateStockLevels(dto.quantity, dto.remaining);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const coaStatus = CoaStatus.PENDING;
        const analysisStatus = AnalysisStatus.WAITING;
        const rawMaterial = await tx.rawMaterial.create({
          data: {
            ...dto,
            factoryId,
            coaStatus,
            analysisStatus,
            releaseStatus: resolveReleaseStatus(
              coaStatus,
              analysisStatus,
              null,
              false,
            ),
          },
        });

        if (dto.quantity > 0) {
          const isFullOpeningBalance = dto.remaining === dto.quantity;
          await tx.stockMovement.create({
            data: {
              rawMaterialId: rawMaterial.id,
              type: isFullOpeningBalance ? 'IN' : 'ADJUSTMENT',
              quantity: isFullOpeningBalance ? dto.quantity : dto.remaining,
              unit: dto.unit,
              referenceNo: dto.lotNo,
              reason: 'Opening stock balance',
              notes: `Initial total quantity: ${dto.quantity} ${dto.unit}; available stock: ${dto.remaining} ${dto.unit}.`,
              movementDate: new Date(),
            },
          });
        }

        return rawMaterial;
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async update(
    id: string,
    dto: UpdateRawMaterialDto,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const { adjustmentReason: rawAdjustmentReason, ...updateData } = dto;
    const existing = await this.findOne(id, factoryId);
    const adjustmentReason = rawAdjustmentReason?.trim();
    const nextQuantity = dto.quantity ?? existing.quantity;
    const nextRemaining = dto.remaining ?? existing.remaining;
    const nextUnit = dto.unit?.trim() || existing.unit;
    const inventoryChanged =
      nextQuantity !== existing.quantity ||
      nextRemaining !== existing.remaining ||
      nextUnit !== existing.unit;

    if (inventoryChanged && !adjustmentReason) {
      throw new BadRequestException(
        'Provide a reason when changing stock quantities or unit.',
      );
    }

    this.validateStockLevels(nextQuantity, nextRemaining, existing.reserved);

    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockRawMaterialForUpdate(tx, id, factoryId);

        if (nextUnit !== existing.unit) {
          const movementHistory = await tx.stockMovement.findFirst({
            where: { rawMaterialId: id },
            select: { id: true },
          });

          if (movementHistory) {
            throw new BadRequestException(
              'The unit cannot be changed after stock movement history exists. Create a new raw material lot to use a different unit.',
            );
          }
        }

        const stockUpdate = await tx.rawMaterial.updateMany({
          where: {
            id,
            factoryId,
            archivedAt: null,
            quantity: existing.quantity,
            remaining: existing.remaining,
            reserved: existing.reserved,
            unit: existing.unit,
          },
          data: { ...updateData, unit: nextUnit },
        });

        if (stockUpdate.count !== 1) {
          const current = await tx.rawMaterial.findFirst({
            where: { id, factoryId, archivedAt: null },
            select: { id: true },
          });
          if (!current) throw new NotFoundException('Raw material not found.');
          throw new ConflictException(
            'Stock changed while updating this raw material. Refresh and retry.',
          );
        }

        if (inventoryChanged) {
          await tx.stockMovement.create({
            data: {
              rawMaterialId: id,
              type: 'ADJUSTMENT',
              quantity: nextRemaining,
              unit: nextUnit,
              referenceNo: existing.lotNo,
              reason: adjustmentReason!,
              notes: `Total quantity: ${existing.quantity} ${existing.unit} -> ${nextQuantity} ${nextUnit}; remaining stock: ${existing.remaining} ${existing.unit} -> ${nextRemaining} ${nextUnit}.`,
              movementDate: new Date(),
            },
          });
        }

        return tx.rawMaterial.findFirst({ where: { id, factoryId } });
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async remove(id: string, factoryId = DEFAULT_FACTORY_ID) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockRawMaterialForUpdate(tx, id, factoryId);
        const rawMaterial = await tx.rawMaterial.findFirst({
          where: { id, factoryId, archivedAt: null },
        });

        if (!rawMaterial) {
          throw new NotFoundException('Raw material not found.');
        }

        if (rawMaterial.remaining > 0 || rawMaterial.reserved > 0) {
          throw new BadRequestException(
            'Available and reserved stock must be zero before archiving this raw material.',
          );
        }

        const activeProductionUsage =
          await tx.productionBatchMaterial.findFirst({
            where: {
              rawMaterialId: id,
              productionBatch: {
                status: {
                  in: [
                    ProductionBatchStatus.PLANNED,
                    ProductionBatchStatus.IN_PROGRESS,
                  ],
                },
              },
            },
            select: { id: true },
          });

        if (activeProductionUsage) {
          throw new BadRequestException(
            'Remove this raw material from active production batches before archiving it.',
          );
        }

        const archived = await tx.rawMaterial.updateMany({
          where: {
            id,
            factoryId,
            archivedAt: null,
            quantity: rawMaterial.quantity,
            remaining: rawMaterial.remaining,
            reserved: rawMaterial.reserved,
          },
          data: {
            archivedAt: new Date(),
          },
        });

        if (archived.count !== 1) {
          throw new ConflictException(
            'Stock changed or the raw material was archived concurrently. Refresh and retry.',
          );
        }

        return {
          success: true,
          message: 'Raw material archived successfully.',
        };
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  private validateStockLevels(
    quantity: number,
    remaining: number,
    reserved = 0,
  ): void {
    if (
      !Number.isFinite(quantity) ||
      !Number.isFinite(remaining) ||
      !Number.isFinite(reserved) ||
      quantity < 0 ||
      remaining < 0 ||
      reserved < 0
    ) {
      throw new BadRequestException(
        'Stock quantities must be finite values of zero or more.',
      );
    }

    if (quantitySumExceeds(remaining, reserved, quantity)) {
      throw new BadRequestException(
        'Available and reserved stock cannot exceed the total quantity.',
      );
    }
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

  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') {
        throw new NotFoundException('Raw material not found.');
      }

      if (error.code === 'P2002') {
        throw new ConflictException(
          'A raw material with this lot number already exists.',
        );
      }
    }

    throw error;
  }

  async getDashboardStats(factoryId = DEFAULT_FACTORY_ID) {
    const now = new Date();
    const todayStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const expiresSoonBefore = new Date(todayStart.getTime() + 31 * 86_400_000);
    const rows = await this.prisma.$queryRaw<
      Array<{
        totalMaterials: string;
        lowStock: string;
        pendingAnalysis: string;
        coaMissing: string;
        expiredCoa: string;
        expiringCoa: string;
        missingExpiryCoa: string;
      }>
    >`
      SELECT
        COUNT(rm."id")::text AS "totalMaterials",
        COUNT(rm."id") FILTER (
          WHERE rm."remaining" <= ${LOW_STOCK_THRESHOLD}
        )::text AS "lowStock",
        COUNT(rm."id") FILTER (
          WHERE rm."analysisStatus" = 'WAITING'::"AnalysisStatus"
        )::text AS "pendingAnalysis",
        COUNT(rm."id") FILTER (
          WHERE COALESCE(latest_coa."status"::text, 'PENDING') = 'PENDING'
        )::text AS "coaMissing",
        COUNT(rm."id") FILTER (
          WHERE latest_coa."expiryDate" IS NOT NULL
            AND latest_coa."expiryDate" < ${todayStart}
        )::text AS "expiredCoa",
        COUNT(rm."id") FILTER (
          WHERE latest_coa."expiryDate" >= ${todayStart}
            AND latest_coa."expiryDate" < ${expiresSoonBefore}
        )::text AS "expiringCoa",
        COUNT(rm."id") FILTER (
          WHERE latest_coa."id" IS NOT NULL
            AND latest_coa."expiryDate" IS NULL
        )::text AS "missingExpiryCoa"
      FROM "RawMaterial" AS rm
      LEFT JOIN LATERAL (
        SELECT coa."id", coa."status", coa."expiryDate"
        FROM "CoaDocument" AS coa
        WHERE coa."rawMaterialId" = rm."id"
        ORDER BY coa."createdAt" DESC, coa."id" DESC
        LIMIT 1
      ) AS latest_coa ON TRUE
      WHERE rm."archivedAt" IS NULL
        AND rm."factoryId" = ${factoryId}
    `;
    const row = rows[0];
    if (!row) {
      throw new InternalServerErrorException(
        'Raw material dashboard statistics could not be calculated.',
      );
    }

    return {
      totalMaterials: parseSafeCount(row.totalMaterials),
      lowStock: parseSafeCount(row.lowStock),
      pendingAnalysis: parseSafeCount(row.pendingAnalysis),
      coaMissing: parseSafeCount(row.coaMissing),
      expiredCoa: parseSafeCount(row.expiredCoa),
      expiringCoa: parseSafeCount(row.expiringCoa),
      missingExpiryCoa: parseSafeCount(row.missingExpiryCoa),
    };
  }
}

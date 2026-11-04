import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AnalysisStatus,
  CoaStatus,
  MaterialReleaseStatus,
  ProductionBatchStatus,
  Prisma,
} from "../generated/prisma/client.js";

import { PrismaService } from "../prisma/prisma.service.js";
import { resolveReleaseStatus } from "../coa/release-status.js";
import { CreateRawMaterialDto } from "./dto/create-raw-material.dto.js";
import { UpdateRawMaterialDto } from "./dto/update-raw-material.dto.js";

const LOW_STOCK_THRESHOLD = 20;

interface FindAllRawMaterialsParams {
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

  async findAll({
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
    const currentPage = Math.max(
      Number.parseInt(String(page ?? "1"), 10) || 1,
      1,
    );

    const pageSize = Math.min(
      Math.max(
        Number.parseInt(String(limit ?? "25"), 10) || 25,
        1,
      ),
      100,
    );

    const trimmedSearch = search?.trim();

    const where: Prisma.RawMaterialWhereInput = {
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
            mode: "insensitive",
          },
        },
        {
          supplier: {
            contains: trimmedSearch,
            mode: "insensitive",
          },
        },
        {
          lotNo: {
            contains: trimmedSearch,
            mode: "insensitive",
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
     * COA filter
     */
    if (
      coaStatus &&
      Object.values(CoaStatus).includes(
        coaStatus as CoaStatus,
      )
    ) {
      where.coaStatus = coaStatus as CoaStatus;
    }

    /*
     * Analysis filter
     */
    if (
      analysisStatus &&
      Object.values(AnalysisStatus).includes(
        analysisStatus as AnalysisStatus,
      )
    ) {
      where.analysisStatus =
        analysisStatus as AnalysisStatus;
    }

    if (
      releaseStatus &&
      Object.values(MaterialReleaseStatus).includes(
        releaseStatus as MaterialReleaseStatus,
      )
    ) {
      if (releaseStatus === MaterialReleaseStatus.AVAILABLE) {
        where.releaseStatus = MaterialReleaseStatus.AVAILABLE;
        where.AND = [{ id: { notIn: await this.findExpiredAvailableMaterialIds() } }];
      } else if (releaseStatus === MaterialReleaseStatus.QUARANTINE) {
        const expiredAvailableIds = await this.findExpiredAvailableMaterialIds();
        where.AND = [
          {
            OR: [
              { releaseStatus: MaterialReleaseStatus.QUARANTINE },
              { id: { in: expiredAvailableIds } },
            ],
          },
        ];
      } else {
        where.releaseStatus = releaseStatus as MaterialReleaseStatus;
      }
    }

    if (lowStock === "true") {
      where.remaining = { lte: LOW_STOCK_THRESHOLD };
    }

    if (
      coaExpiry === "EXPIRED" ||
      coaExpiry === "EXPIRING_SOON" ||
      coaExpiry === "MISSING_EXPIRY"
    ) {
      const now = new Date();
      const todayStart = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      const expiresSoonBefore = new Date(
        todayStart.getTime() + 31 * 86_400_000,
      );
      let matchingRows: Array<{ id: string }>;
      if (coaExpiry === "EXPIRED") {
        matchingRows = await this.prisma.$queryRaw<Array<{ id: string }>>`
              SELECT rm."id" AS "id"
              FROM "RawMaterial" AS rm
              JOIN LATERAL (
                SELECT coa."expiryDate"
                FROM "CoaDocument" AS coa
                WHERE coa."rawMaterialId" = rm."id"
                ORDER BY coa."createdAt" DESC, coa."id" DESC
                LIMIT 1
              ) AS latest_coa ON TRUE
              WHERE rm."archivedAt" IS NULL
                AND latest_coa."expiryDate" IS NOT NULL
                AND latest_coa."expiryDate" < ${todayStart}
            `;
      } else if (coaExpiry === "EXPIRING_SOON") {
        matchingRows = await this.prisma.$queryRaw<Array<{ id: string }>>`
              SELECT rm."id" AS "id"
              FROM "RawMaterial" AS rm
              JOIN LATERAL (
                SELECT coa."expiryDate"
                FROM "CoaDocument" AS coa
                WHERE coa."rawMaterialId" = rm."id"
                ORDER BY coa."createdAt" DESC, coa."id" DESC
                LIMIT 1
              ) AS latest_coa ON TRUE
              WHERE rm."archivedAt" IS NULL
                AND latest_coa."expiryDate" >= ${todayStart}
                AND latest_coa."expiryDate" < ${expiresSoonBefore}
            `;
      } else {
        matchingRows = await this.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT rm."id" AS "id"
          FROM "RawMaterial" AS rm
          JOIN LATERAL (
            SELECT coa."expiryDate"
            FROM "CoaDocument" AS coa
            WHERE coa."rawMaterialId" = rm."id"
            ORDER BY coa."createdAt" DESC, coa."id" DESC
            LIMIT 1
          ) AS latest_coa ON TRUE
          WHERE rm."archivedAt" IS NULL
            AND latest_coa."expiryDate" IS NULL
        `;
      }

      where.id = { in: matchingRows.map(({ id }) => id) };
    }

    /*
     * Total matching records
     */
    const total = await this.prisma.rawMaterial.count({
      where,
    });

    /*
     * Paginated records
     */
    const rows = await this.prisma.rawMaterial.findMany({
      where,

      skip: (currentPage - 1) * pageSize,

      take: pageSize,

      orderBy: {
        createdAt: "desc",
      },
      include: {
        coaDocuments: {
          take: 1,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { status: true, expiryDate: true },
        },
      },
    });
    const data = rows.map(({ coaDocuments, ...material }) => {
      const latestCoa = coaDocuments[0] ?? null;
      return {
        ...material,
        releaseStatus: resolveReleaseStatus(
          material.coaStatus,
          material.analysisStatus,
          latestCoa?.expiryDate ?? null,
        ),
        latestCoa,
      };
    });

    const totalPages =
      total === 0
        ? 0
        : Math.ceil(total / pageSize);

    return {
      data,

      meta: {
        page: currentPage,
        limit: pageSize,
        total,
        totalPages,
        hasNextPage:
          currentPage < totalPages,
        hasPreviousPage:
          currentPage > 1,
      },
    };
  }

  async getFilterOptions() {
    const [suppliers, warehouses] = await Promise.all([
      this.prisma.rawMaterial.findMany({
        where: { archivedAt: null },
        distinct: ["supplier"],
        orderBy: { supplier: "asc" },
        select: { supplier: true },
      }),
      this.prisma.rawMaterial.findMany({
        where: { archivedAt: null },
        distinct: ["warehouse"],
        orderBy: { warehouse: "asc" },
        select: { warehouse: true },
      }),
    ]);

    return {
      suppliers: suppliers
        .map(({ supplier }) => supplier.trim())
        .filter(Boolean),
      warehouses: warehouses
        .map(({ warehouse }) => warehouse.trim())
        .filter(Boolean),
      coaStatuses: Object.values(CoaStatus),
      analysisStatuses: Object.values(AnalysisStatus),
    };
  }

  private async findExpiredAvailableMaterialIds(): Promise<string[]> {
    const now = new Date();
    const todayStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT rm."id" AS "id"
      FROM "RawMaterial" AS rm
      JOIN LATERAL (
        SELECT coa."expiryDate"
        FROM "CoaDocument" AS coa
        WHERE coa."rawMaterialId" = rm."id"
        ORDER BY coa."createdAt" DESC, coa."id" DESC
        LIMIT 1
      ) AS latest_coa ON TRUE
      WHERE rm."archivedAt" IS NULL
        AND rm."releaseStatus"::text = ${MaterialReleaseStatus.AVAILABLE}
        AND latest_coa."expiryDate" IS NOT NULL
        AND latest_coa."expiryDate" < ${todayStart}
    `;
    return rows.map(({ id }) => id);
  }

  async findOne(id: string) {
    const rawMaterial = await this.prisma.rawMaterial.findFirst({
      where: {
        id,
        archivedAt: null,
      },
      include: {
        coaDocuments: {
          take: 1,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { status: true, expiryDate: true },
        },
      },
    });

    if (!rawMaterial) {
      throw new NotFoundException("Raw material not found.");
    }

    const { coaDocuments, ...material } = rawMaterial;
    const latestCoa = coaDocuments[0] ?? null;
    return {
      ...material,
      releaseStatus: resolveReleaseStatus(
        material.coaStatus,
        material.analysisStatus,
        latestCoa?.expiryDate ?? null,
      ),
      latestCoa,
    };
  }

  async getTraceability(id: string) {
    const rawMaterial = await this.prisma.rawMaterial.findFirst({
      where: { id, archivedAt: null },
      select: { id: true },
    });

    if (!rawMaterial) {
      throw new NotFoundException("Raw material not found.");
    }

    return this.prisma.productionBatchMaterial.findMany({
      where: { rawMaterialId: id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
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
  }

  async create(dto: CreateRawMaterialDto) {
    this.validateStockLevels(dto.quantity, dto.remaining);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const rawMaterial = await tx.rawMaterial.create({ data: dto });

        if (dto.remaining > 0) {
          const isFullOpeningBalance = dto.remaining === dto.quantity;
          await tx.stockMovement.create({
            data: {
              rawMaterialId: rawMaterial.id,
              type: isFullOpeningBalance ? "IN" : "ADJUSTMENT",
              quantity: isFullOpeningBalance ? dto.quantity : dto.remaining,
              unit: dto.unit,
              referenceNo: dto.lotNo,
              reason: "Opening stock balance",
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
  ) {
    const { adjustmentReason: rawAdjustmentReason, ...updateData } = dto;
    const existing = await this.findOne(id);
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
        "Provide a reason when changing stock quantities or unit.",
      );
    }

    this.validateStockLevels(
      nextQuantity,
      nextRemaining,
      existing.reserved,
    );

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (nextUnit !== existing.unit) {
          const movementHistory = await tx.stockMovement.findFirst({
            where: { rawMaterialId: id },
            select: { id: true },
          });

          if (movementHistory) {
            throw new BadRequestException(
              "The unit cannot be changed after stock movement history exists. Create a new raw material lot to use a different unit.",
            );
          }
        }

        const stockUpdate = await tx.rawMaterial.updateMany({
          where: {
            id,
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
            where: { id, archivedAt: null },
            select: { id: true },
          });
          if (!current) throw new NotFoundException("Raw material not found.");
          throw new ConflictException(
            "Stock changed while updating this raw material. Refresh and retry.",
          );
        }

        if (inventoryChanged) {
          await tx.stockMovement.create({
            data: {
              rawMaterialId: id,
              type: "ADJUSTMENT",
              quantity: nextRemaining,
              unit: nextUnit,
              referenceNo: existing.lotNo,
              reason: adjustmentReason!,
              notes: `Total quantity: ${existing.quantity} ${existing.unit} -> ${nextQuantity} ${nextUnit}; remaining stock: ${existing.remaining} ${existing.unit} -> ${nextRemaining} ${nextUnit}.`,
              movementDate: new Date(),
            },
          });
        }

        return tx.rawMaterial.findUnique({ where: { id } });
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async remove(id: string) {
    const rawMaterial = await this.findOne(id);

    if (rawMaterial.remaining > 0 || rawMaterial.reserved > 0) {
      throw new BadRequestException(
        "Available and reserved stock must be zero before archiving this raw material.",
      );
    }

    const activeProductionUsage =
      await this.prisma.productionBatchMaterial.findFirst({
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
        "Remove this raw material from active production batches before archiving it.",
      );
    }

    try {
      const archived = await this.prisma.rawMaterial.updateMany({
        where: {
          id,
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
          "Stock changed or the raw material was archived concurrently. Refresh and retry.",
        );
      }

      return {
        success: true,
        message: "Raw material archived successfully.",
      };
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  private validateStockLevels(
    quantity: number,
    remaining: number,
    reserved = 0,
  ): void {
    if (remaining + reserved > quantity) {
      throw new BadRequestException(
        "Available and reserved stock cannot exceed the total quantity.",
      );
    }
  }

  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        throw new NotFoundException("Raw material not found.");
      }

      if (error.code === "P2002") {
        throw new ConflictException(
          "A raw material with this lot number already exists.",
        );
      }
    }

    throw error;
  }

  async getDashboardStats() {
    const now = new Date();
    const todayStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const expiresSoonBefore = new Date(
      todayStart.getTime() + 31 * 86_400_000,
    );

    const [
      totalMaterials,
      lowStock,
      pendingAnalysis,
      coaMissing,
      expiredCoaRows,
      expiringCoaRows,
      missingExpiryCoaRows,
    ] = await Promise.all([
      this.prisma.rawMaterial.count({
        where: { archivedAt: null },
      }),
      this.prisma.rawMaterial.count({
        where: {
          archivedAt: null,
          remaining: { lte: LOW_STOCK_THRESHOLD },
        },
      }),
      this.prisma.rawMaterial.count({
        where: {
          archivedAt: null,
          analysisStatus: "WAITING",
        },
      }),
      this.prisma.rawMaterial.count({
        where: {
          archivedAt: null,
          coaStatus: "PENDING",
        },
      }),
      this.prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS "count"
        FROM "RawMaterial" AS rm
        JOIN LATERAL (
          SELECT coa."expiryDate"
          FROM "CoaDocument" AS coa
          WHERE coa."rawMaterialId" = rm."id"
          ORDER BY coa."createdAt" DESC, coa."id" DESC
          LIMIT 1
        ) AS latest_coa ON TRUE
        WHERE rm."archivedAt" IS NULL
          AND latest_coa."expiryDate" IS NOT NULL
          AND latest_coa."expiryDate" < ${todayStart}
      `,
      this.prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS "count"
        FROM "RawMaterial" AS rm
        JOIN LATERAL (
          SELECT coa."expiryDate"
          FROM "CoaDocument" AS coa
          WHERE coa."rawMaterialId" = rm."id"
          ORDER BY coa."createdAt" DESC, coa."id" DESC
          LIMIT 1
        ) AS latest_coa ON TRUE
        WHERE rm."archivedAt" IS NULL
          AND latest_coa."expiryDate" >= ${todayStart}
          AND latest_coa."expiryDate" < ${expiresSoonBefore}
      `,
      this.prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS "count"
        FROM "RawMaterial" AS rm
        JOIN LATERAL (
          SELECT coa."expiryDate"
          FROM "CoaDocument" AS coa
          WHERE coa."rawMaterialId" = rm."id"
          ORDER BY coa."createdAt" DESC, coa."id" DESC
          LIMIT 1
        ) AS latest_coa ON TRUE
        WHERE rm."archivedAt" IS NULL
          AND latest_coa."expiryDate" IS NULL
      `,
    ]);

    return {
      totalMaterials,
      lowStock,
      pendingAnalysis,
      coaMissing,
      expiredCoa: expiredCoaRows[0]?.count ?? 0,
      expiringCoa: expiringCoaRows[0]?.count ?? 0,
      missingExpiryCoa: missingExpiryCoaRows[0]?.count ?? 0,
    };
  }
}

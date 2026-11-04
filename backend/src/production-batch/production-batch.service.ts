import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import {
  Prisma,
  ProductionBatchStatus,
} from "../generated/prisma/client.js";

import { PrismaService } from "../prisma/prisma.service.js";
import { isCoaExpired } from "../coa/coa-expiry.js";
import { CreateProductionBatchDto } from "./dto/create-production-batch.dto.js";

function parseBatchDate(value: string | undefined, endExclusive = false) {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException("Production dates must use YYYY-MM-DD format.");
  }

  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new BadRequestException("Invalid production date.");
  }
  if (endExclusive) parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed;
}

@Injectable()
export class ProductionBatchService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async findAll({
    page,
    limit,
    search,
    status,
    createdFrom,
    createdTo,
  }: {
    page?: string | number;
    limit?: string | number;
    search?: string;
    status?: string;
    createdFrom?: string;
    createdTo?: string;
  } = {}) {
    const currentPage = Math.max(
      Number.parseInt(String(page ?? "1"), 10) || 1,
      1,
    );
    const pageSize = Math.min(
      Math.max(Number.parseInt(String(limit ?? "25"), 10) || 25, 1),
      100,
    );

    const term = search?.trim().slice(0, 100);
    if (
      status &&
      !Object.values(ProductionBatchStatus).includes(
        status as ProductionBatchStatus,
      )
    ) {
      throw new BadRequestException("Production batch status is invalid.");
    }

    const where: Prisma.ProductionBatchWhereInput = {};
    if (status) where.status = status as ProductionBatchStatus;
    const fromDate = parseBatchDate(createdFrom);
    const toDateExclusive = parseBatchDate(createdTo, true);
    if (fromDate && toDateExclusive && fromDate >= toDateExclusive) {
      throw new BadRequestException("Start date must be on or before end date.");
    }
    if (fromDate || toDateExclusive) {
      where.createdAt = {
        ...(fromDate ? { gte: fromDate } : {}),
        ...(toDateExclusive ? { lt: toDateExclusive } : {}),
      };
    }
    if (term) {
      where.OR = [
        { batchNo: { contains: term, mode: "insensitive" } },
        { productName: { contains: term, mode: "insensitive" } },
        {
          materials: {
            some: {
              rawMaterial: {
                is: {
                  OR: [
                    { lotNo: { contains: term, mode: "insensitive" } },
                    { name: { contains: term, mode: "insensitive" } },
                  ],
                },
              },
            },
          },
        },
      ];
    }

    const [total, statusCounts, data] = await Promise.all([
      this.prisma.productionBatch.count({ where }),
      this.prisma.productionBatch.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      this.prisma.productionBatch.findMany({
        where,
        skip: (currentPage - 1) * pageSize,
        take: pageSize,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: {
          materials: {
            include: {
              rawMaterial: true,
            },
          },
        },
      }),
    ]);

    const countFor = (status: ProductionBatchStatus) =>
      statusCounts.find((entry) => entry.status === status)?._count._all ?? 0;
    const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);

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
      summary: {
        total,
        planned: countFor(ProductionBatchStatus.PLANNED),
        inProgress: countFor(ProductionBatchStatus.IN_PROGRESS),
        completed: countFor(ProductionBatchStatus.COMPLETED),
        cancelled: countFor(ProductionBatchStatus.CANCELLED),
      },
    };
  }

  async getDashboardSummary(from?: string) {
    const requestedStart = from ? new Date(from) : null;
    if (from && (!requestedStart || Number.isNaN(requestedStart.getTime()))) {
      throw new BadRequestException("Dashboard date range is invalid.");
    }

    const rangeStart = requestedStart ?? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const completedWhere = {
      status: ProductionBatchStatus.COMPLETED,
      completedAt: { gte: rangeStart },
    };

    const [total, statusCounts, recent, completedInRange] = await Promise.all([
      this.prisma.productionBatch.count(),
      this.prisma.productionBatch.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      this.prisma.productionBatch.findMany({
        take: 5,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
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
      this.prisma.productionBatch.findMany({
        where: completedWhere,
        orderBy: [{ completedAt: "desc" }, { id: "desc" }],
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
    ]);

    const countFor = (status: ProductionBatchStatus) =>
      statusCounts.find((entry) => entry.status === status)?._count._all ?? 0;

    return {
      summary: {
        total,
        planned: countFor(ProductionBatchStatus.PLANNED),
        inProgress: countFor(ProductionBatchStatus.IN_PROGRESS),
        completed: countFor(ProductionBatchStatus.COMPLETED),
        cancelled: countFor(ProductionBatchStatus.CANCELLED),
      },
      recent,
      completedInRange,
    };
  }

  async search(query: string) {
    const term = query.trim().slice(0, 100);

    if (term.length < 2) {
      return [];
    }

    return this.prisma.productionBatch.findMany({
      where: {
        OR: [
          { batchNo: { contains: term, mode: "insensitive" } },
          { productName: { contains: term, mode: "insensitive" } },
          {
            materials: {
              some: {
                rawMaterial: {
                  is: {
                    OR: [
                      { lotNo: { contains: term, mode: "insensitive" } },
                      { name: { contains: term, mode: "insensitive" } },
                    ],
                  },
                },
              },
            },
          },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: {
        id: true,
        batchNo: true,
        productName: true,
        status: true,
      },
    });
  }

  async findOne(id: string) {
    const batch =
      await this.prisma.productionBatch.findUnique({
        where: {
          id,
        },
        include: {
          materials: {
            include: {
              rawMaterial: true,
            },
          },
        },
      });

    if (!batch) {
      throw new NotFoundException(
        "Production batch not found.",
      );
    }

    return batch;
  }

  async create(
    dto: CreateProductionBatchDto,
  ) {
    const batchNo = dto.batchNo.trim();
    const productName = dto.productName.trim();
    const unit = dto.unit?.trim() || undefined;

    if (!batchNo || !productName) {
      throw new BadRequestException(
        "Batch number and product name are required.",
      );
    }

    const existing =
      await this.prisma.productionBatch.findUnique({
        where: {
          batchNo,
        },
      });

    if (existing) {
      throw new BadRequestException(
        "A production batch with this batch number already exists.",
      );
    }

    try {
      return await this.prisma.productionBatch.create({
        data: {
          batchNo,
          productName,
          plannedQuantity: dto.plannedQuantity ?? null,
          unit: unit ?? null,
          status: ProductionBatchStatus.PLANNED,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException(
          "A production batch with this batch number already exists.",
        );
      }

      throw error;
    }
  }

  async updateStatus(
    id: string,
    status: ProductionBatchStatus,
    actualQuantity?: number,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockBatchForUpdate(tx, id);
      const batch = await tx.productionBatch.findUnique({ where: { id } });

      if (!batch) {
        throw new NotFoundException("Production batch not found.");
      }

      if (batch.status === status) return batch;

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
          "Actual quantity must be greater than zero when completing a production batch.",
        );
      }

      const now = new Date();
      return tx.productionBatch.update({
        where: { id },
        data: {
          status,
          ...(status === ProductionBatchStatus.IN_PROGRESS
            ? { startedAt: now }
            : {}),
          ...(status === ProductionBatchStatus.COMPLETED
            ? { completedAt: now, actualQuantity }
            : {}),
        },
      });
    });
  }

  async addMaterial(
    productionBatchId: string,
    rawMaterialId: string,
    quantityUsed: number,
    unit: string,
  ) {
    if (
      !Number.isFinite(quantityUsed) ||
      quantityUsed <= 0
    ) {
      throw new BadRequestException(
        "Quantity used must be greater than zero.",
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
        await this.lockBatchForUpdate(tx, productionBatchId);
        const batch =
          await tx.productionBatch.findUnique({
            where: {
              id: productionBatchId,
            },
          });

        if (!batch) {
          throw new NotFoundException(
            "Production batch not found.",
          );
        }

        if (
          batch.status ===
            ProductionBatchStatus.COMPLETED ||
          batch.status ===
            ProductionBatchStatus.CANCELLED
        ) {
          throw new BadRequestException(
            "Materials cannot be added to a completed or cancelled batch.",
          );
        }

        const rawMaterial =
          await tx.rawMaterial.findFirst({
            where: {
              id: rawMaterialId,
              archivedAt: null,
            },
          });

        if (!rawMaterial) {
          throw new NotFoundException(
            "Raw material not found.",
          );
        }

        /*
         * IMPORTANT:
         * Aynı raw material lotu aynı production batch'e
         * ikinci kez eklenemez.
         */
        const existingMaterial =
          await tx.productionBatchMaterial.findUnique(
            {
              where: {
                productionBatchId_rawMaterialId: {
                  productionBatchId,
                  rawMaterialId,
                },
              },
            },
          );

        if (existingMaterial) {
          throw new BadRequestException(
            `Raw material lot ${rawMaterial.lotNo} is already added to production batch ${batch.batchNo}.`,
          );
        }

        if (
          rawMaterial.releaseStatus !==
          "AVAILABLE"
        ) {
          throw new BadRequestException(
            `Raw material ${rawMaterial.lotNo} cannot be used. Release status is ${rawMaterial.releaseStatus}.`,
          );
        }

        const latestCoa = await tx.coaDocument.findFirst({
          where: { rawMaterialId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { expiryDate: true },
        });
        if (latestCoa && isCoaExpired(latestCoa.expiryDate)) {
          throw new BadRequestException(
            `Raw material ${rawMaterial.lotNo} cannot be used because its COA has expired.`,
          );
        }

        const stockUpdate = await tx.rawMaterial.updateMany({
          where: {
            id: rawMaterialId,
            archivedAt: null,
            releaseStatus: "AVAILABLE",
            unit,
            remaining: {
              gte: quantityUsed,
            },
          },
          data: {
            remaining: {
              decrement: quantityUsed,
            },
          },
        });

        if (stockUpdate.count !== 1) {
          const currentRawMaterial =
            await tx.rawMaterial.findUnique({
              where: {
                id: rawMaterialId,
              },
            });

          if (!currentRawMaterial) {
            throw new NotFoundException(
              "Raw material not found.",
            );
          }

          if (currentRawMaterial.releaseStatus !== "AVAILABLE") {
            throw new BadRequestException(
              `Raw material ${currentRawMaterial.lotNo} cannot be used. Release status is ${currentRawMaterial.releaseStatus}.`,
            );
          }

          if (currentRawMaterial.unit !== unit) {
            throw new BadRequestException(
              `Unit mismatch. Raw material unit is ${currentRawMaterial.unit}, but ${unit} was provided.`,
            );
          }

          if (currentRawMaterial.remaining < quantityUsed) {
            throw new BadRequestException(
              `Insufficient stock. Available: ${currentRawMaterial.remaining} ${currentRawMaterial.unit}.`,
            );
          }

          throw new ConflictException(
            "Stock changed while adding this material. Refresh and retry.",
          );
        }

        const updatedRawMaterial =
          await tx.rawMaterial.findUnique({
            where: {
              id: rawMaterialId,
            },
          });

        if (!updatedRawMaterial) {
          throw new NotFoundException(
            "Raw material not found.",
          );
        }

        const previousRemaining =
          updatedRawMaterial.remaining + quantityUsed;
        const newRemaining = updatedRawMaterial.remaining;

        const material =
          await tx.productionBatchMaterial.create(
            {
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
              },

              include: {
                rawMaterial: true,
                productionBatch: true,
              },
            },
          );

        await tx.stockMovement.create({
          data: {
            rawMaterialId,
            type: "OUT",
            quantity: quantityUsed,
            unit,
            referenceNo:
              batch.batchNo,
            reason:
              "Production batch material usage",
            notes: `Used in production batch ${batch.batchNo} (${batch.productName}).`,
            movementDate: new Date(),
          },
        });

        return {
          ...material,

          stock: {
            previousRemaining,

            used: quantityUsed,

            newRemaining,
          },
        };
      },
    );
  }

  async removeMaterial(
    productionBatchId: string,
    rawMaterialId: string,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.lockBatchForUpdate(tx, productionBatchId);
        const batch =
          await tx.productionBatch.findUnique({
            where: {
              id: productionBatchId,
            },
          });

        if (!batch) {
          throw new NotFoundException(
            "Production batch not found.",
          );
        }

        if (
          batch.status ===
            ProductionBatchStatus.COMPLETED ||
          batch.status ===
            ProductionBatchStatus.CANCELLED
        ) {
          throw new BadRequestException(
            "Materials cannot be removed from a completed or cancelled batch.",
          );
        }

        const material =
          await tx.productionBatchMaterial.findUnique(
            {
              where: {
                productionBatchId_rawMaterialId: {
                  productionBatchId,
                  rawMaterialId,
                },
              },
            },
          );

        if (!material) {
          throw new NotFoundException(
            "Production batch material not found.",
          );
        }

        const rawMaterial =
          await tx.rawMaterial.findUnique({
            where: {
              id: rawMaterialId,
            },
          });

        if (!rawMaterial) {
          throw new NotFoundException(
            "Raw material not found.",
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
            type: "IN",
            quantity:
              material.quantityUsed,
            unit: material.unit,
            referenceNo:
              batch.batchNo,
            reason:
              "Production batch material removal",
            notes: `Returned from production batch ${batch.batchNo} (${batch.productName}).`,
            movementDate: new Date(),
          },
        });

        const stockUpdate = await tx.rawMaterial.updateMany({
          where: {
            id: rawMaterialId,
            archivedAt: null,
            unit: material.unit,
            remaining: {
              lte: rawMaterial.quantity - material.quantityUsed,
            },
          },
          data: {
            remaining: {
              increment: material.quantityUsed,
            },
          },
        });

        if (stockUpdate.count !== 1) {
          throw new ConflictException(
            "Stock changed while restoring this material. Refresh and retry.",
          );
        }

        const updatedRawMaterial =
          await tx.rawMaterial.findUnique({
            where: {
              id: rawMaterialId,
            },
          });

        if (!updatedRawMaterial) {
          throw new NotFoundException(
            "Raw material not found.",
          );
        }

        const newRemaining = updatedRawMaterial.remaining;
        const previousRemaining =
          newRemaining - material.quantityUsed;

        return {
          success: true,

          message:
            "Raw material removed from production batch and stock restored.",

          stock: {
            previousRemaining,

            restored:
              material.quantityUsed,

            newRemaining,
          },
        };
      },
    );
  }

  private async lockBatchForUpdate(
    tx: Prisma.TransactionClient,
    productionBatchId: string,
  ): Promise<void> {
    await tx.$queryRaw`
      SELECT "id"
      FROM "ProductionBatch"
      WHERE "id" = ${productionBatchId}
      FOR UPDATE
    `;
  }
}

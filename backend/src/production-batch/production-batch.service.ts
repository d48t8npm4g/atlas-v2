import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import {
  ProductionBatchStatus,
} from "../generated/prisma/client.js";

import { PrismaService } from "../prisma/prisma.service.js";
import { isCoaExpired } from "../coa/coa-expiry.js";
import { CreateProductionBatchDto } from "./dto/create-production-batch.dto.js";

@Injectable()
export class ProductionBatchService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async findAll() {
    return this.prisma.productionBatch.findMany({
      orderBy: {
        createdAt: "desc",
      },
      include: {
        materials: {
          include: {
            rawMaterial: true,
          },
        },
      },
    });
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
    const existing =
      await this.prisma.productionBatch.findUnique({
        where: {
          batchNo: dto.batchNo,
        },
      });

    if (existing) {
      throw new BadRequestException(
        "A production batch with this batch number already exists.",
      );
    }

    return this.prisma.productionBatch.create({
      data: {
        batchNo: dto.batchNo,
        productName: dto.productName,
        plannedQuantity:
          dto.plannedQuantity ?? null,
        unit: dto.unit ?? null,
        status:
          ProductionBatchStatus.PLANNED,
      },
    });
  }

  async updateStatus(
    id: string,
    status: ProductionBatchStatus,
    actualQuantity?: number,
  ) {
    const batch = await this.findOne(id);

    if (batch.status === status) {
      return batch;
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
      status ===
      ProductionBatchStatus.COMPLETED
    ) {
      if (
        actualQuantity === undefined ||
        actualQuantity === null ||
        !Number.isFinite(actualQuantity) ||
        actualQuantity <= 0
      ) {
        throw new BadRequestException(
          "Actual quantity must be greater than zero when completing a production batch.",
        );
      }
    }

    const now = new Date();

    const statusUpdate = await this.prisma.productionBatch.updateMany({
      where: {
        id,
        status: batch.status,
      },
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

    if (statusUpdate.count !== 1) {
      throw new ConflictException(
        "Production batch status changed concurrently. Refresh and retry.",
      );
    }

    return this.prisma.productionBatch.findUnique({
      where: { id },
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
}

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import {
  ProductionBatchStatus,
} from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";
import { CreateProductionBatchDto } from "./dto/create-production-batch.dto";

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

    let startedAt:
      | Date
      | null
      | undefined;

    let completedAt:
      | Date
      | null
      | undefined;

    if (
      status ===
      ProductionBatchStatus.IN_PROGRESS
    ) {
      startedAt =
        batch.startedAt ?? now;
    }

    if (
      status ===
      ProductionBatchStatus.COMPLETED
    ) {
      startedAt =
        batch.startedAt ?? now;

      completedAt =
        batch.completedAt ?? now;
    }

    if (
      status ===
      ProductionBatchStatus.CANCELLED
    ) {
      completedAt =
        batch.completedAt ?? now;
    }

    return this.prisma.productionBatch.update({
      where: {
        id,
      },
      data: {
        status,
        startedAt,
        completedAt,
        ...(status ===
        ProductionBatchStatus.COMPLETED
          ? {
              actualQuantity,
            }
          : {}),
      },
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

        if (
          rawMaterial.remaining <
          quantityUsed
        ) {
          throw new BadRequestException(
            `Insufficient stock. Available: ${rawMaterial.remaining} ${rawMaterial.unit}.`,
          );
        }

        if (
          rawMaterial.unit !== unit
        ) {
          throw new BadRequestException(
            `Unit mismatch. Raw material unit is ${rawMaterial.unit}, but ${unit} was provided.`,
          );
        }

        const newRemaining =
          rawMaterial.remaining -
          quantityUsed;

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

        await tx.rawMaterial.update({
          where: {
            id: rawMaterialId,
          },
          data: {
            remaining: newRemaining,
          },
        });

        return {
          ...material,

          stock: {
            previousRemaining:
              rawMaterial.remaining,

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

        const newRemaining =
          rawMaterial.remaining +
          material.quantityUsed;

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

        await tx.rawMaterial.update({
          where: {
            id: rawMaterialId,
          },
          data: {
            remaining: newRemaining,
          },
        });

        return {
          success: true,

          message:
            "Raw material removed from production batch and stock restored.",

          stock: {
            previousRemaining:
              rawMaterial.remaining,

            restored:
              material.quantityUsed,

            newRemaining,
          },
        };
      },
    );
  }
}
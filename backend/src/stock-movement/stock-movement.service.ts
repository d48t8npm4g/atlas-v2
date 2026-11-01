import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { Prisma, StockMovementType } from "../generated/prisma/client.js";

import { PrismaService } from "../prisma/prisma.service.js";
import { isCoaExpired } from "../coa/coa-expiry.js";

@Injectable()
export class StockMovementService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async findRecent(limit = 10) {
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 10, 1), 100);

    return this.prisma.stockMovement.findMany({
      where: { rawMaterial: { archivedAt: null } },
      orderBy: [{ movementDate: "desc" }, { id: "desc" }],
      take: safeLimit,
      include: {
        rawMaterial: {
          select: { id: true, lotNo: true, name: true },
        },
      },
    });
  }

  async findByRawMaterial(
    rawMaterialId: string,
  ) {
    const rawMaterial =
      await this.prisma.rawMaterial.findUnique({
        where: {
          id: rawMaterialId,
        },
      });

    if (!rawMaterial) {
      throw new NotFoundException(
        "Raw material not found.",
      );
    }

    return this.prisma.stockMovement.findMany({
      where: {
        rawMaterialId,
      },
      orderBy: {
        movementDate: "desc",
      },
    });
  }

  async create(
    rawMaterialId: string,
    data: {
      type: StockMovementType;
      quantity: number;
      unit: string;
      referenceNo?: string;
      reason?: string;
      notes?: string;
      movementDate?: Date;
    },
  ) {
    if (!Number.isFinite(data.quantity) || data.quantity <= 0) {
      throw new BadRequestException(
        "Quantity must be greater than zero.",
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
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

        if (data.unit !== rawMaterial.unit) {
          throw new BadRequestException(
            `Unit mismatch. Raw material unit is ${rawMaterial.unit}, but ${data.unit} was provided.`,
          );
        }

        let newRemaining =
          rawMaterial.remaining;
        let newReserved = rawMaterial.reserved;

        if (data.type === "IN") {
          newRemaining += data.quantity;
        }

        if (data.type === "OUT") {
          if (
            rawMaterial.releaseStatus !==
            "AVAILABLE"
          ) {
            throw new BadRequestException(
              `Raw material ${rawMaterial.lotNo} cannot be used. Release status is ${rawMaterial.releaseStatus}.`,
            );
          }

          await this.ensureCoaCurrent(tx, rawMaterialId, rawMaterial.lotNo);

          if (
            rawMaterial.remaining <
            data.quantity
          ) {
            throw new BadRequestException(
              `Insufficient stock. Available: ${rawMaterial.remaining} ${rawMaterial.unit}.`,
            );
          }

          newRemaining -= data.quantity;
        }

        if (data.type === "ADJUSTMENT") {
          if (
            data.quantity + rawMaterial.reserved >
            rawMaterial.quantity
          ) {
            throw new BadRequestException(
              "Adjusted available stock plus reservations cannot exceed the total quantity.",
            );
          }

          newRemaining = data.quantity;
        }

        if (data.type === "RESERVATION") {
          if (
            rawMaterial.releaseStatus !==
            "AVAILABLE"
          ) {
            throw new BadRequestException(
              `Raw material ${rawMaterial.lotNo} cannot be reserved. Release status is ${rawMaterial.releaseStatus}.`,
            );
          }

          await this.ensureCoaCurrent(tx, rawMaterialId, rawMaterial.lotNo);

          if (
            rawMaterial.remaining <
            data.quantity
          ) {
            throw new BadRequestException(
              `Insufficient stock for reservation. Available: ${rawMaterial.remaining} ${rawMaterial.unit}.`,
            );
          }

          newRemaining -= data.quantity;
          newReserved += data.quantity;
        }

        if (data.type === "RELEASE") {
          if (
            rawMaterial.reserved <
            data.quantity
          ) {
            throw new BadRequestException(
              `Cannot release more than reserved stock. Reserved: ${rawMaterial.reserved} ${rawMaterial.unit}.`,
            );
          }

          newRemaining += data.quantity;
          newReserved -= data.quantity;
        }

        if (newRemaining < 0) {
          throw new BadRequestException(
            "Insufficient stock.",
          );
        }

        const movement =
          await tx.stockMovement.create({
            data: {
              rawMaterialId,
              type: data.type,
              quantity: data.quantity,
              unit: data.unit,
              referenceNo:
                data.referenceNo,
              reason: data.reason,
              notes: data.notes,
              movementDate:
                data.movementDate ??
                new Date(),
            },
          });

        if (data.type === "OUT") {
          const stockUpdate = await tx.rawMaterial.updateMany({
            where: {
              id: rawMaterialId,
              archivedAt: null,
              releaseStatus: "AVAILABLE",
              unit: data.unit,
              remaining: rawMaterial.remaining,
              reserved: rawMaterial.reserved,
            },
            data: {
              remaining: {
                decrement: data.quantity,
              },
            },
          });

          if (stockUpdate.count !== 1) {
            throw new ConflictException(
              "Stock changed while recording this movement. Refresh and retry.",
            );
          }
        } else if (data.type === "IN") {
          const stockUpdate = await tx.rawMaterial.updateMany({
            where: {
              id: rawMaterialId,
              archivedAt: null,
              unit: data.unit,
            },
            data: {
              quantity: {
                increment: data.quantity,
              },
              remaining: {
                increment: data.quantity,
              },
            },
          });

          if (stockUpdate.count !== 1) {
            throw new ConflictException(
              "Stock changed while recording this movement. Refresh and retry.",
            );
          }
        } else if (data.type === "ADJUSTMENT") {
          const stockUpdate = await tx.rawMaterial.updateMany({
            where: {
              id: rawMaterialId,
              archivedAt: null,
              unit: data.unit,
              remaining: rawMaterial.remaining,
              reserved: rawMaterial.reserved,
            },
            data: {
              remaining: newRemaining,
            },
          });

          if (stockUpdate.count !== 1) {
            throw new ConflictException(
              "Stock changed while recording this adjustment. Refresh and retry.",
            );
          }
        } else if (
          data.type === "RESERVATION" ||
          data.type === "RELEASE"
        ) {
          const stockUpdate = await tx.rawMaterial.updateMany({
            where: {
              id: rawMaterialId,
              archivedAt: null,
              unit: data.unit,
              remaining: rawMaterial.remaining,
              reserved: rawMaterial.reserved,
              ...(data.type === "RESERVATION"
                ? { releaseStatus: "AVAILABLE" as const }
                : {}),
            },
            data: {
              remaining: newRemaining,
              reserved: newReserved,
            },
          });

          if (stockUpdate.count !== 1) {
            throw new ConflictException(
              "Stock changed while recording this reservation. Refresh and retry.",
            );
          }
        }

        return movement;
      },
    );
  }

  private async ensureCoaCurrent(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
    lotNo: string,
  ) {
    const latestCoa = await tx.coaDocument.findFirst({
      where: { rawMaterialId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { expiryDate: true },
    });

    if (latestCoa && isCoaExpired(latestCoa.expiryDate)) {
      throw new BadRequestException(
        `Raw material ${lotNo} cannot be used because its COA has expired.`,
      );
    }
  }
}

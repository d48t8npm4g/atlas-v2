import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import { StockMovementType } from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class StockMovementService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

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
    if (data.quantity <= 0) {
      throw new BadRequestException(
        "Quantity must be greater than zero.",
      );
    }

    return this.prisma.$transaction(
      async (tx) => {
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

        let newRemaining =
          rawMaterial.remaining;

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

          if (
            rawMaterial.remaining <
            data.quantity
          ) {
            throw new BadRequestException(
              `Insufficient stock for reservation. Available: ${rawMaterial.remaining} ${rawMaterial.unit}.`,
            );
          }
        }

        if (data.type === "RELEASE") {
          if (
            rawMaterial.remaining <
            data.quantity
          ) {
            throw new BadRequestException(
              `Cannot release more than available stock. Available: ${rawMaterial.remaining} ${rawMaterial.unit}.`,
            );
          }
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

        await tx.rawMaterial.update({
          where: {
            id: rawMaterialId,
          },
          data: {
            remaining: newRemaining,
          },
        });

        return movement;
      },
    );
  }
}
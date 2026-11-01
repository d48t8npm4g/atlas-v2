import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AnalysisStatus,
  CoaStatus,
  ProductionBatchStatus,
  Prisma,
} from "../generated/prisma/client.js";

import { PrismaService } from "../prisma/prisma.service.js";
import { CreateRawMaterialDto } from "./dto/create-raw-material.dto.js";
import { UpdateRawMaterialDto } from "./dto/update-raw-material.dto.js";

interface FindAllRawMaterialsParams {
  search?: string;
  supplier?: string;
  warehouse?: string;
  coaStatus?: string;
  analysisStatus?: string;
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

    /*
     * Total matching records
     */
    const total = await this.prisma.rawMaterial.count({
      where,
    });

    /*
     * Paginated records
     */
    const data = await this.prisma.rawMaterial.findMany({
      where,

      skip: (currentPage - 1) * pageSize,

      take: pageSize,

      orderBy: {
        createdAt: "desc",
      },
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

  async findOne(id: string) {
    const rawMaterial = await this.prisma.rawMaterial.findFirst({
      where: {
        id,
        archivedAt: null,
      },
    });

    if (!rawMaterial) {
      throw new NotFoundException("Raw material not found.");
    }

    return rawMaterial;
  }

  async create(dto: CreateRawMaterialDto) {
    this.validateStockLevels(dto.quantity, dto.remaining);

    try {
      return await this.prisma.rawMaterial.create({
        data: dto,
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async update(
    id: string,
    dto: UpdateRawMaterialDto,
  ) {
    const existing = await this.findOne(id);
    this.validateStockLevels(
      dto.quantity ?? existing.quantity,
      dto.remaining ?? existing.remaining,
      existing.reserved,
    );

    try {
      const stockUpdate = await this.prisma.rawMaterial.updateMany({
        where: {
          id,
          archivedAt: null,
          quantity: existing.quantity,
          remaining: existing.remaining,
          reserved: existing.reserved,
        },
        data: dto,
      });

      if (stockUpdate.count !== 1) {
        await this.findOne(id);
        throw new ConflictException(
          "Stock changed while updating this raw material. Refresh and retry.",
        );
      }

      return this.findOne(id);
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
    const totalMaterials =
      await this.prisma.rawMaterial.count({
        where: { archivedAt: null },
      });

    const lowStock =
      await this.prisma.rawMaterial.count({
        where: {
          archivedAt: null,
          remaining: {
            lte: 20,
          },
        },
      });

    const pendingAnalysis =
      await this.prisma.rawMaterial.count({
        where: {
          archivedAt: null,
          analysisStatus: "WAITING",
        },
      });

    const coaMissing =
      await this.prisma.rawMaterial.count({
        where: {
          archivedAt: null,
          coaStatus: "PENDING",
        },
      });

    return {
      totalMaterials,
      lowStock,
      pendingAnalysis,
      coaMissing,
    };
  }
}

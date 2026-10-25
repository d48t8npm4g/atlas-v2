import { Injectable } from "@nestjs/common";
import {
  AnalysisStatus,
  CoaStatus,
  Prisma,
} from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";
import { CreateRawMaterialDto } from "./dto/create-raw-material.dto";
import { UpdateRawMaterialDto } from "./dto/update-raw-material.dto";

interface FindAllRawMaterialsParams {
  search?: string;
  supplier?: string;
  warehouse?: string;
  coaStatus?: string;
  analysisStatus?: string;
  page?: string;
  limit?: string;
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
      Number.parseInt(page ?? "1", 10) || 1,
      1,
    );

    const pageSize = Math.min(
      Math.max(
        Number.parseInt(limit ?? "25", 10) || 25,
        1,
      ),
      100,
    );

    const trimmedSearch = search?.trim();

    const where: Prisma.RawMaterialWhereInput = {};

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
    return this.prisma.rawMaterial.findUnique({
      where: {
        id,
      },
    });
  }

  async create(dto: CreateRawMaterialDto) {
    return this.prisma.rawMaterial.create({
      data: dto,
    });
  }

  async update(
    id: string,
    dto: UpdateRawMaterialDto,
  ) {
    return this.prisma.rawMaterial.update({
      where: {
        id,
      },
      data: dto,
    });
  }

  async remove(id: string) {
    return this.prisma.rawMaterial.delete({
      where: {
        id,
      },
    });
  }

  async getDashboardStats() {
    const totalMaterials =
      await this.prisma.rawMaterial.count();

    const lowStock =
      await this.prisma.rawMaterial.count({
        where: {
          remaining: {
            lte: 20,
          },
        },
      });

    const pendingAnalysis =
      await this.prisma.rawMaterial.count({
        where: {
          analysisStatus: "WAITING",
        },
      });

    const coaMissing =
      await this.prisma.rawMaterial.count({
        where: {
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
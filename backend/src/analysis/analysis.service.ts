import {
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import {
  AnalysisStatus,
  CoaStatus,
  MaterialReleaseStatus,
  Prisma,
} from "../generated/prisma/client.js";

import { PrismaService } from "../prisma/prisma.service.js";
import {
  CreateAnalysisDto,
  UpdateAnalysisDto,
} from "./dto/analysis.dto.js";

@Injectable()
export class AnalysisService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(rawMaterialId: string) {
    await this.ensureRawMaterialExists(rawMaterialId);

    return this.prisma.labAnalysis.findMany({
      where: {
        rawMaterialId,
      },
      orderBy: {
        createdAt: "desc",
      },
    });
  }

  async findOne(
    rawMaterialId: string,
    analysisId: string,
  ) {
    await this.ensureRawMaterialExists(rawMaterialId);

    const analysis = await this.prisma.labAnalysis.findFirst({
      where: {
        id: analysisId,
        rawMaterialId,
      },
    });

    if (!analysis) {
      throw new NotFoundException("Analysis not found");
    }

    return analysis;
  }

  async create(
    rawMaterialId: string,
    dto: CreateAnalysisDto,
  ) {
    await this.ensureRawMaterialExists(rawMaterialId);

    return this.prisma.$transaction(async (tx) => {
      const analysis = await tx.labAnalysis.create({
        data: {
          rawMaterialId,
          analysisNo: dto.analysisNo || null,
          laboratory: dto.laboratory || null,
          analyst: dto.analyst || null,
          analysisDate: dto.analysisDate
            ? new Date(dto.analysisDate)
            : null,
          resultSummary: dto.resultSummary || null,
          results: dto.results ?? undefined,
          status: AnalysisStatus.WAITING,
        },
      });

      await this.syncRawMaterialStatus(tx, rawMaterialId);
      return analysis;
    });
  }

  async update(
    rawMaterialId: string,
    analysisId: string,
    dto: UpdateAnalysisDto,
  ) {
    await this.findOne(rawMaterialId, analysisId);

    return this.prisma.labAnalysis.update({
      where: {
        id: analysisId,
      },
      data: {
        analysisNo:
          dto.analysisNo !== undefined
            ? dto.analysisNo || null
            : undefined,

        laboratory:
          dto.laboratory !== undefined
            ? dto.laboratory || null
            : undefined,

        analyst:
          dto.analyst !== undefined
            ? dto.analyst || null
            : undefined,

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
          dto.results !== undefined
            ? dto.results
            : undefined,
      },
    });
  }

  async updateStatus(
    rawMaterialId: string,
    analysisId: string,
    status: AnalysisStatus,
  ) {
    await this.findOne(rawMaterialId, analysisId);

    return this.prisma.$transaction(async (tx) => {
      const analysis = await tx.labAnalysis.update({
          where: {
            id: analysisId,
          },
          data: {
            status,
            completedAt:
              status === AnalysisStatus.COMPLETED
                ? new Date()
                : null,
          },
        });

      await this.syncRawMaterialStatus(tx, rawMaterialId);
      return analysis;
    });
  }

  async remove(
    rawMaterialId: string,
    analysisId: string,
  ) {
    await this.findOne(
      rawMaterialId,
      analysisId,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.labAnalysis.delete({
        where: {
          id: analysisId,
        },
      });

      await this.syncRawMaterialStatus(tx, rawMaterialId);
    });

    return {
      success: true,
      message: "Analysis deleted successfully",
    };
  }

  private async syncRawMaterialStatus(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
  ): Promise<void> {
    const [latestAnalysis, rawMaterial] = await Promise.all([
      tx.labAnalysis.findFirst({
        where: {
          rawMaterialId,
        },
        orderBy: [
          { createdAt: "desc" },
          { id: "desc" },
        ],
        select: {
          status: true,
        },
      }),
      tx.rawMaterial.findUnique({
        where: {
          id: rawMaterialId,
        },
        select: {
          coaStatus: true,
        },
      }),
    ]);

    if (!rawMaterial) {
      throw new NotFoundException("Raw material not found");
    }

    const analysisStatus =
      latestAnalysis?.status ?? AnalysisStatus.WAITING;
    let releaseStatus: MaterialReleaseStatus;

    if (rawMaterial.coaStatus === CoaStatus.REJECTED) {
      releaseStatus = MaterialReleaseStatus.REJECTED;
    } else if (
      rawMaterial.coaStatus === CoaStatus.APPROVED &&
      analysisStatus === AnalysisStatus.COMPLETED
    ) {
      releaseStatus = MaterialReleaseStatus.AVAILABLE;
    } else {
      releaseStatus = MaterialReleaseStatus.QUARANTINE;
    }

    await tx.rawMaterial.update({
      where: {
        id: rawMaterialId,
      },
      data: {
        analysisStatus,
        releaseStatus,
      },
    });
  }

  private async ensureRawMaterialExists(
    rawMaterialId: string,
  ) {
    const rawMaterial =
      await this.prisma.rawMaterial.findFirst({
        where: {
          id: rawMaterialId,
          archivedAt: null,
        },
        select: {
          id: true,
        },
      });

    if (!rawMaterial) {
      throw new NotFoundException(
        "Raw material not found",
      );
    }

    return rawMaterial;
  }
}

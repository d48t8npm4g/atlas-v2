import {
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import {
  Prisma,
  AnalysisStatus,
  CoaStatus,
  MaterialReleaseStatus,
} from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";

interface CreateAnalysisDto {
  analysisNo?: string;
  laboratory?: string;
  analyst?: string;
  analysisDate?: string;
  resultSummary?: string;
  results?: Prisma.InputJsonValue;
}

interface UpdateAnalysisDto {
  analysisNo?: string;
  laboratory?: string;
  analyst?: string;
  analysisDate?: string;
  resultSummary?: string;
  results?: Prisma.InputJsonValue;
}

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

    const analysis = await this.prisma.labAnalysis.create({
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

    await this.prisma.rawMaterial.update({
      where: {
        id: rawMaterialId,
      },
      data: {
        analysisStatus: AnalysisStatus.WAITING,
        releaseStatus: MaterialReleaseStatus.QUARANTINE,
      },
    });

    return analysis;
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

    const completedAt =
      status === AnalysisStatus.COMPLETED
        ? new Date()
        : null;

    const rawMaterial =
      await this.prisma.rawMaterial.findUnique({
        where: {
          id: rawMaterialId,
        },
        select: {
          coaStatus: true,
        },
      });

    if (!rawMaterial) {
      throw new NotFoundException(
        "Raw material not found",
      );
    }

    let releaseStatus: MaterialReleaseStatus;

    if (
      rawMaterial.coaStatus === CoaStatus.REJECTED
    ) {
      releaseStatus =
        MaterialReleaseStatus.REJECTED;
    } else if (
      rawMaterial.coaStatus === CoaStatus.APPROVED &&
      status === AnalysisStatus.COMPLETED
    ) {
      releaseStatus =
        MaterialReleaseStatus.AVAILABLE;
    } else {
      releaseStatus =
        MaterialReleaseStatus.QUARANTINE;
    }

    const [analysis] =
      await this.prisma.$transaction([
        this.prisma.labAnalysis.update({
          where: {
            id: analysisId,
          },
          data: {
            status,
            completedAt,
          },
        }),

        this.prisma.rawMaterial.update({
          where: {
            id: rawMaterialId,
          },
          data: {
            analysisStatus: status,
            releaseStatus,
          },
        }),
      ]);

    return analysis;
  }

  async remove(
    rawMaterialId: string,
    analysisId: string,
  ) {
    await this.findOne(
      rawMaterialId,
      analysisId,
    );

    await this.prisma.labAnalysis.delete({
      where: {
        id: analysisId,
      },
    });

    const remainingAnalyses =
      await this.prisma.labAnalysis.findMany({
        where: {
          rawMaterialId,
        },
        orderBy: {
          createdAt: "desc",
        },
      });

    const latestAnalysis =
      remainingAnalyses[0];

    const rawMaterial =
      await this.prisma.rawMaterial.findUnique({
        where: {
          id: rawMaterialId,
        },
        select: {
          coaStatus: true,
        },
      });

    const analysisStatus =
      latestAnalysis?.status ??
      AnalysisStatus.WAITING;

    let releaseStatus: MaterialReleaseStatus;

    if (
      rawMaterial?.coaStatus ===
      CoaStatus.REJECTED
    ) {
      releaseStatus =
        MaterialReleaseStatus.REJECTED;
    } else if (
      rawMaterial?.coaStatus ===
        CoaStatus.APPROVED &&
      analysisStatus ===
        AnalysisStatus.COMPLETED
    ) {
      releaseStatus =
        MaterialReleaseStatus.AVAILABLE;
    } else {
      releaseStatus =
        MaterialReleaseStatus.QUARANTINE;
    }

    await this.prisma.rawMaterial.update({
      where: {
        id: rawMaterialId,
      },
      data: {
        analysisStatus,
        releaseStatus,
      },
    });

    return {
      success: true,
      message: "Analysis deleted successfully",
    };
  }

  private async ensureRawMaterialExists(
    rawMaterialId: string,
  ) {
    const rawMaterial =
      await this.prisma.rawMaterial.findUnique({
        where: {
          id: rawMaterialId,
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
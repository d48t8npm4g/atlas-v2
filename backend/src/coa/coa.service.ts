import {
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import {
  CoaStatus,
  MaterialReleaseStatus,
  AnalysisStatus,
  Prisma,
} from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";
import { CreateCoaDto } from "./dto/create-coa.dto";

@Injectable()
export class CoaService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(rawMaterialId: string) {
    await this.ensureRawMaterialExists(rawMaterialId);

    return this.prisma.coaDocument.findMany({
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
    coaId: string,
  ) {
    await this.ensureRawMaterialExists(rawMaterialId);

    const coa = await this.prisma.coaDocument.findFirst({
      where: {
        id: coaId,
        rawMaterialId,
      },
    });

    if (!coa) {
      throw new NotFoundException(
        "COA document not found.",
      );
    }

    return coa;
  }

  async create(
    rawMaterialId: string,
    dto: CreateCoaDto,
  ) {
    await this.ensureRawMaterialExists(rawMaterialId);

    const status = dto.status
      ? (dto.status as CoaStatus)
      : CoaStatus.PENDING;

    const data: Prisma.CoaDocumentCreateInput = {
      documentName: dto.documentName,
      documentNo: dto.documentNo,
      fileUrl: dto.fileUrl,
      issueDate: dto.issueDate
        ? new Date(dto.issueDate)
        : undefined,
      expiryDate: dto.expiryDate
        ? new Date(dto.expiryDate)
        : undefined,
      status,

      rawMaterial: {
        connect: {
          id: rawMaterialId,
        },
      },
    };

    const coa = await this.prisma.coaDocument.create({
      data,
    });

    const rawMaterial =
      await this.prisma.rawMaterial.findUnique({
        where: {
          id: rawMaterialId,
        },
        select: {
          analysisStatus: true,
        },
      });

    if (rawMaterial) {
      const releaseStatus =
        this.calculateReleaseStatus(
          status,
          rawMaterial.analysisStatus,
        );

      await this.prisma.rawMaterial.update({
        where: {
          id: rawMaterialId,
        },
        data: {
          coaStatus: status,
          releaseStatus,
        },
      });
    }

    return coa;
  }

  async updateStatus(
    rawMaterialId: string,
    coaId: string,
    status: CoaStatus,
  ) {
    const coa = await this.findOne(
      rawMaterialId,
      coaId,
    );

    const rawMaterial =
      await this.prisma.rawMaterial.findUnique({
        where: {
          id: rawMaterialId,
        },
        select: {
          analysisStatus: true,
        },
      });

    if (!rawMaterial) {
      throw new NotFoundException(
        "Raw material not found.",
      );
    }

    const releaseStatus =
      this.calculateReleaseStatus(
        status,
        rawMaterial.analysisStatus,
      );

    const [updatedCoa] =
      await this.prisma.$transaction([
        this.prisma.coaDocument.update({
          where: {
            id: coa.id,
          },
          data: {
            status,
          },
        }),

        this.prisma.rawMaterial.update({
          where: {
            id: rawMaterialId,
          },
          data: {
            coaStatus: status,
            releaseStatus,
          },
        }),
      ]);

    return updatedCoa;
  }

  async remove(
    rawMaterialId: string,
    coaId: string,
  ) {
    const coa = await this.findOne(
      rawMaterialId,
      coaId,
    );

    await this.prisma.coaDocument.delete({
      where: {
        id: coa.id,
      },
    });

    const latestCoa =
      await this.prisma.coaDocument.findFirst({
        where: {
          rawMaterialId,
        },
        orderBy: {
          createdAt: "desc",
        },
      });

    const rawMaterial =
      await this.prisma.rawMaterial.findUnique({
        where: {
          id: rawMaterialId,
        },
        select: {
          analysisStatus: true,
        },
      });

    if (rawMaterial) {
      const coaStatus =
        latestCoa?.status ?? CoaStatus.PENDING;

      const releaseStatus =
        this.calculateReleaseStatus(
          coaStatus,
          rawMaterial.analysisStatus,
        );

      await this.prisma.rawMaterial.update({
        where: {
          id: rawMaterialId,
        },
        data: {
          coaStatus,
          releaseStatus,
        },
      });
    }

    return {
      success: true,
      message: "COA deleted successfully",
    };
  }

  private calculateReleaseStatus(
    coaStatus: CoaStatus,
    analysisStatus: AnalysisStatus,
  ): MaterialReleaseStatus {
    if (coaStatus === CoaStatus.REJECTED) {
      return MaterialReleaseStatus.REJECTED;
    }

    if (
      coaStatus === CoaStatus.APPROVED &&
      analysisStatus === AnalysisStatus.COMPLETED
    ) {
      return MaterialReleaseStatus.AVAILABLE;
    }

    return MaterialReleaseStatus.QUARANTINE;
  }

  private async ensureRawMaterialExists(
    rawMaterialId: string,
  ) {
    const material =
      await this.prisma.rawMaterial.findUnique({
        where: {
          id: rawMaterialId,
        },
        select: {
          id: true,
        },
      });

    if (!material) {
      throw new NotFoundException(
        "Raw material not found.",
      );
    }
  }
}
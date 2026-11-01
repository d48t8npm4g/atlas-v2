import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { access, mkdir, rm, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";

import {
  CoaStatus,
  MaterialReleaseStatus,
  AnalysisStatus,
  Prisma,
} from "../generated/prisma/client.js";

import { PrismaService } from "../prisma/prisma.service.js";
import { CreateCoaDto } from "./dto/create-coa.dto.js";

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

    if (dto.issueDate && dto.expiryDate) {
      const issueDate = new Date(dto.issueDate);
      const expiryDate = new Date(dto.expiryDate);
      if (expiryDate < issueDate) {
        throw new BadRequestException(
          "Expiry date must be the same as or later than the issue date.",
        );
      }
    }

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
      status: CoaStatus.PENDING,

      rawMaterial: {
        connect: {
          id: rawMaterialId,
        },
      },
    };

    return this.prisma.$transaction(async (tx) => {
      const coa = await tx.coaDocument.create({ data });
      await this.syncRawMaterialStatus(tx, rawMaterialId);
      return coa;
    });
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

    return this.prisma.$transaction(async (tx) => {
      const updatedCoa = await tx.coaDocument.update({
        where: {
          id: coa.id,
        },
        data: {
          status,
        },
      });

      await this.syncRawMaterialStatus(tx, rawMaterialId);
      return updatedCoa;
    });
  }

  async uploadFile(
    rawMaterialId: string,
    coaId: string,
    file: { mimetype: string; buffer: Buffer },
  ) {
    const coa = await this.findOne(rawMaterialId, coaId);
    const extensions: Record<string, string> = {
      "application/pdf": ".pdf",
      "image/png": ".png",
      "image/jpeg": ".jpg",
    };
    const extension = extensions[file.mimetype];

    if (!extension || !this.hasExpectedSignature(file.mimetype, file.buffer)) {
      throw new BadRequestException("Only valid PDF, PNG, or JPEG files can be attached.");
    }

    const filename = `${randomUUID()}${extension}`;
    const directory = this.getUploadDirectory();
    const filePath = join(directory, filename);
    const previousFilename = coa.fileUrl?.startsWith("local:")
      ? coa.fileUrl.slice("local:".length)
      : null;
    if (previousFilename && (basename(previousFilename) !== previousFilename || previousFilename.includes(".."))) {
      throw new BadRequestException("Stored COA attachment reference is invalid.");
    }
    await mkdir(directory, { recursive: true });
    await writeFile(filePath, file.buffer, { flag: "wx" });

    let updated;
    try {
      updated = await this.prisma.coaDocument.update({
        where: { id: coa.id },
        data: { fileUrl: `local:${filename}` },
      });
    } catch (error) {
      await rm(filePath, { force: true });
      throw error;
    }

    if (previousFilename) await rm(join(directory, previousFilename), { force: true });
    return updated;
  }

  async getFileForDownload(rawMaterialId: string, coaId: string) {
    const coa = await this.findOne(rawMaterialId, coaId);
    if (!coa.fileUrl?.startsWith("local:")) {
      throw new NotFoundException("No uploaded COA file was found.");
    }

    const filename = coa.fileUrl.slice("local:".length);
    if (basename(filename) !== filename || filename.includes("..")) {
      throw new NotFoundException("COA file not found.");
    }

    const extension = extname(filename).toLowerCase();
    if (![".pdf", ".png", ".jpg"].includes(extension)) {
      throw new NotFoundException("COA file not found.");
    }

    const path = join(this.getUploadDirectory(), filename);
    try {
      await access(path);
    } catch {
      throw new NotFoundException("COA file not found.");
    }

    return { path, extension };
  }

  async remove(
    rawMaterialId: string,
    coaId: string,
  ) {
    const coa = await this.findOne(
      rawMaterialId,
      coaId,
    );

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.coaDocument.delete({
        where: {
          id: coa.id,
        },
      });

      await this.syncRawMaterialStatus(tx, rawMaterialId);

      return {
        success: true,
        message: "COA deleted successfully",
      };
    });

    if (coa.fileUrl?.startsWith("local:")) {
      const filename = coa.fileUrl.slice("local:".length);
      if (basename(filename) === filename && !filename.includes("..")) {
        await rm(join(this.getUploadDirectory(), filename), { force: true });
      }
    }

    return result;
  }

  private hasExpectedSignature(mimeType: string, buffer: Buffer) {
    if (mimeType === "application/pdf") return buffer.subarray(0, 5).toString() === "%PDF-";
    if (mimeType === "image/png") return buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    if (mimeType === "image/jpeg") return buffer.subarray(0, 3).toString("hex") === "ffd8ff";
    return false;
  }

  private getUploadDirectory() {
    return process.env.COA_UPLOAD_DIR?.trim() || join(process.cwd(), "uploads", "coa");
  }

  private async syncRawMaterialStatus(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
  ): Promise<void> {
    const [latestCoa, rawMaterial] = await Promise.all([
      tx.coaDocument.findFirst({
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
          analysisStatus: true,
        },
      }),
    ]);

    if (!rawMaterial) {
      throw new NotFoundException("Raw material not found.");
    }

    const coaStatus = latestCoa?.status ?? CoaStatus.PENDING;
    const releaseStatus = this.calculateReleaseStatus(
      coaStatus,
      rawMaterial.analysisStatus,
    );

    await tx.rawMaterial.update({
      where: {
        id: rawMaterialId,
      },
      data: {
        coaStatus,
        releaseStatus,
      },
    });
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
      await this.prisma.rawMaterial.findFirst({
        where: {
          id: rawMaterialId,
          archivedAt: null,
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

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';

import {
  CoaStatus,
  MaterialReleaseStatus,
  AnalysisStatus,
  Prisma,
} from '../generated/prisma/client.js';
import type { CoaDocument } from '../generated/prisma/client.js';

import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';
import {
  normalizePagination,
  resolveCurrentPage,
} from '../shared/pagination.js';
import { CreateCoaDto } from './dto/create-coa.dto.js';
import { UpdateCoaMetadataDto } from './dto/update-coa-metadata.dto.js';
import { resolveReleaseStatus } from './release-status.js';

@Injectable()
export class CoaService {
  private readonly logger = new Logger(CoaService.name);

  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    rawMaterialId: string,
    page?: string | number,
    limit?: string | number,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.ensureRawMaterialExists(rawMaterialId, factoryId);

    const { requestedPage, pageSize } = normalizePagination(page, limit);
    const where = { rawMaterialId, rawMaterial: { factoryId } };
    const snapshot = await this.prisma.$transaction(
      async (transaction) => {
        const total = await transaction.coaDocument.count({ where });
        const totalPages = Math.ceil(total / pageSize);
        const currentPage = resolveCurrentPage(requestedPage, total, pageSize);
        const data = await transaction.coaDocument.findMany({
          where,
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });

        return { currentPage, data, total, totalPages };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    return {
      data: snapshot.data,
      meta: {
        page: snapshot.currentPage,
        limit: pageSize,
        total: snapshot.total,
        totalPages: snapshot.totalPages,
        hasNextPage: snapshot.currentPage < snapshot.totalPages,
        hasPreviousPage: snapshot.currentPage > 1 && snapshot.total > 0,
      },
    };
  }

  async findOne(
    rawMaterialId: string,
    coaId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.ensureRawMaterialExists(rawMaterialId, factoryId);

    const coa = await this.prisma.coaDocument.findFirst({
      where: {
        id: coaId,
        rawMaterialId,
        rawMaterial: { factoryId },
      },
    });

    if (!coa) {
      throw new NotFoundException('COA document not found.');
    }

    return coa;
  }

  async create(
    rawMaterialId: string,
    dto: CreateCoaDto,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.ensureRawMaterialExists(rawMaterialId, factoryId);

    if (dto.issueDate && dto.expiryDate) {
      const issueDate = new Date(dto.issueDate);
      const expiryDate = new Date(dto.expiryDate);
      if (expiryDate < issueDate) {
        throw new BadRequestException(
          'Expiry date must be the same as or later than the issue date.',
        );
      }
    }

    const data: Prisma.CoaDocumentCreateInput = {
      documentName: dto.documentName.trim(),
      documentNo: dto.documentNo?.trim() || null,
      fileUrl: dto.fileUrl?.trim() || null,
      issueDate: dto.issueDate ? new Date(dto.issueDate) : undefined,
      expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : undefined,
      status: CoaStatus.PENDING,

      rawMaterial: {
        connect: {
          id: rawMaterialId,
        },
      },
    };

    return this.prisma.$transaction(async (tx) => {
      await this.lockRawMaterial(tx, rawMaterialId, factoryId);
      const coa = await tx.coaDocument.create({ data });
      await this.syncRawMaterialStatus(tx, rawMaterialId, factoryId);
      return coa;
    });
  }

  async updateStatus(
    rawMaterialId: string,
    coaId: string,
    status: CoaStatus,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.findOne(rawMaterialId, coaId, factoryId);

    return this.prisma.$transaction(async (tx) => {
      await this.lockRawMaterial(tx, rawMaterialId, factoryId);
      const current = await this.lockCoa(tx, rawMaterialId, coaId, factoryId);
      const updatedCoa = await tx.coaDocument.update({
        where: {
          id: current.id,
        },
        data: {
          status,
        },
      });

      await this.syncRawMaterialStatus(tx, rawMaterialId, factoryId);
      return updatedCoa;
    });
  }

  async updateMetadata(
    rawMaterialId: string,
    coaId: string,
    dto: UpdateCoaMetadataDto,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.findOne(rawMaterialId, coaId, factoryId);

    return this.prisma.$transaction(async (tx) => {
      await this.lockRawMaterial(tx, rawMaterialId, factoryId);
      const existing = await this.lockCoa(tx, rawMaterialId, coaId, factoryId);
      const issueDate =
        dto.issueDate === undefined
          ? existing.issueDate
          : dto.issueDate === null
            ? null
            : new Date(dto.issueDate);
      const expiryDate =
        dto.expiryDate === undefined
          ? existing.expiryDate
          : dto.expiryDate === null
            ? null
            : new Date(dto.expiryDate);
      const issueDateChanged =
        dto.issueDate !== undefined &&
        (issueDate?.getTime() ?? null) !==
          (existing.issueDate?.getTime() ?? null);
      const expiryDateChanged =
        dto.expiryDate !== undefined &&
        (expiryDate?.getTime() ?? null) !==
          (existing.expiryDate?.getTime() ?? null);

      if (issueDate && expiryDate && expiryDate < issueDate) {
        throw new BadRequestException(
          'Expiry date must be the same as or later than the issue date.',
        );
      }

      const data: Prisma.CoaDocumentUpdateInput = {};
      if (dto.documentName != null) data.documentName = dto.documentName.trim();
      if (dto.documentNo !== undefined)
        data.documentNo = dto.documentNo?.trim() || null;
      if (dto.issueDate !== undefined) data.issueDate = issueDate;
      if (dto.expiryDate !== undefined) data.expiryDate = expiryDate;
      if (issueDateChanged || expiryDateChanged)
        data.status = CoaStatus.PENDING;

      const updatedCoa = await tx.coaDocument.update({
        where: { id: existing.id },
        data,
      });
      await this.syncRawMaterialStatus(tx, rawMaterialId, factoryId);
      return updatedCoa;
    });
  }

  async uploadFile(
    rawMaterialId: string,
    coaId: string,
    file: { mimetype: string; buffer: Buffer },
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.findOne(rawMaterialId, coaId, factoryId);
    const extensionsByMime: Record<string, string> = {
      'application/pdf': '.pdf',
      'image/png': '.png',
      'image/jpeg': '.jpg',
    };
    const declaredExtension = extensionsByMime[file.mimetype];
    const extension = this.getExtensionFromSignature(file.buffer);

    if (
      !extension ||
      (file.mimetype !== 'application/octet-stream' &&
        declaredExtension !== extension)
    ) {
      throw new BadRequestException(
        'Only valid PDF, PNG, or JPEG files can be attached.',
      );
    }

    const filename = `${randomUUID()}${extension}`;
    const directory = this.getUploadDirectory();
    const filePath = join(directory, filename);
    await mkdir(directory, { recursive: true });
    try {
      await writeFile(filePath, file.buffer, { flag: 'wx' });
    } catch (error) {
      await this.removeAttachment(filePath, filename);
      throw error;
    }

    let replacement: { coa: CoaDocument; previousFilename: string | null };
    try {
      replacement = await this.prisma.$transaction(async (tx) => {
        await this.lockRawMaterial(tx, rawMaterialId, factoryId);
        const current = await this.lockCoa(tx, rawMaterialId, coaId, factoryId);
        const previousFilename = current.fileUrl?.startsWith('local:')
          ? current.fileUrl.slice('local:'.length)
          : null;
        if (
          previousFilename &&
          (basename(previousFilename) !== previousFilename ||
            previousFilename.includes('..'))
        ) {
          throw new BadRequestException(
            'Stored COA attachment reference is invalid.',
          );
        }

        const updatedCoa = await tx.coaDocument.update({
          where: { id: current.id },
          data: { fileUrl: `local:${filename}`, status: CoaStatus.PENDING },
        });
        await this.syncRawMaterialStatus(tx, rawMaterialId, factoryId);
        return { coa: updatedCoa, previousFilename };
      });
    } catch (error) {
      await this.removeAttachment(filePath, filename);
      throw error;
    }

    if (replacement.previousFilename) {
      await this.removeAttachment(
        join(directory, replacement.previousFilename),
        replacement.previousFilename,
      );
    }
    return replacement.coa;
  }

  async getFileForDownload(
    rawMaterialId: string,
    coaId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const coa = await this.findOne(rawMaterialId, coaId, factoryId);
    if (!coa.fileUrl?.startsWith('local:')) {
      throw new NotFoundException('No uploaded COA file was found.');
    }

    const filename = coa.fileUrl.slice('local:'.length);
    if (basename(filename) !== filename || filename.includes('..')) {
      throw new NotFoundException('COA file not found.');
    }

    const extension = extname(filename).toLowerCase();
    if (!['.pdf', '.png', '.jpg'].includes(extension)) {
      throw new NotFoundException('COA file not found.');
    }

    const path = join(this.getUploadDirectory(), filename);
    const safeDocumentName =
      (coa.documentName || 'coa-document')
        .normalize('NFC')
        // eslint-disable-next-line no-control-regex -- Remove control characters from the downloaded filename.
        .replace(/[\\/:\u0000-\u001f\u007f]/g, '_')
        .trim()
        .slice(0, 120) || 'coa-document';

    let fileHandle: Awaited<ReturnType<typeof open>>;
    try {
      fileHandle = await open(path, 'r');
    } catch {
      throw new NotFoundException('COA file not found.');
    }

    try {
      const fileStats = await fileHandle.stat();
      if (!fileStats.isFile()) {
        throw new NotFoundException('COA file not found.');
      }

      return {
        stream: fileHandle.createReadStream({ autoClose: true }),
        extension,
        downloadName: `${safeDocumentName}${extension}`,
      };
    } catch (error) {
      await fileHandle.close().catch(() => undefined);
      if (error instanceof NotFoundException) throw error;
      throw new NotFoundException('COA file not found.');
    }
  }

  async remove(
    rawMaterialId: string,
    coaId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    await this.findOne(rawMaterialId, coaId, factoryId);

    const deleted = await this.prisma.$transaction(async (tx) => {
      await this.lockRawMaterial(tx, rawMaterialId, factoryId);
      const coa = await this.lockCoa(tx, rawMaterialId, coaId, factoryId);
      await tx.coaDocument.delete({
        where: {
          id: coa.id,
        },
      });

      await this.syncRawMaterialStatus(tx, rawMaterialId, factoryId);

      return {
        result: {
          success: true,
          message: 'COA deleted successfully',
        },
        fileUrl: coa.fileUrl,
      };
    });

    if (deleted.fileUrl?.startsWith('local:')) {
      const filename = deleted.fileUrl.slice('local:'.length);
      if (basename(filename) === filename && !filename.includes('..')) {
        await this.removeAttachment(
          join(this.getUploadDirectory(), filename),
          filename,
        );
      }
    }

    return deleted.result;
  }

  private async lockCoa(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
    coaId: string,
    factoryId: string,
  ): Promise<CoaDocument> {
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "CoaDocument"
      WHERE "id" = ${coaId} AND "rawMaterialId" = ${rawMaterialId}
        AND EXISTS (SELECT 1 FROM "RawMaterial" rm WHERE rm."id" = ${rawMaterialId} AND rm."factoryId" = ${factoryId})
      FOR UPDATE
    `;

    const coa = await tx.coaDocument.findFirst({
      where: { id: coaId, rawMaterialId, rawMaterial: { factoryId } },
    });
    if (!coa) {
      throw new NotFoundException('COA document not found.');
    }
    return coa;
  }

  private async lockRawMaterial(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
    factoryId: string,
  ): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "RawMaterial"
      WHERE "id" = ${rawMaterialId} AND "factoryId" = ${factoryId} AND "archivedAt" IS NULL
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Raw material not found.');
    }
  }

  private getExtensionFromSignature(buffer: Buffer): string | null {
    if (buffer.subarray(0, 5).toString() === '%PDF-') return '.pdf';
    if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
      return '.png';
    }
    if (buffer.subarray(0, 3).toString('hex') === 'ffd8ff') return '.jpg';
    return null;
  }

  private async removeAttachment(
    path: string,
    filename: string,
  ): Promise<void> {
    try {
      await rm(path, { force: true });
    } catch {
      this.logger.warn(`Could not clean up COA attachment ${filename}.`);
    }
  }

  private getUploadDirectory() {
    return (
      process.env.COA_UPLOAD_DIR?.trim() ||
      join(process.cwd(), 'uploads', 'coa')
    );
  }

  private async syncRawMaterialStatus(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
    factoryId: string,
  ): Promise<void> {
    const [latestCoa, rawMaterial] = await Promise.all([
      tx.coaDocument.findFirst({
        where: {
          rawMaterialId,
          rawMaterial: { factoryId },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          status: true,
          expiryDate: true,
        },
      }),
      tx.rawMaterial.findFirst({
        where: { id: rawMaterialId, factoryId },
        select: {
          analysisStatus: true,
        },
      }),
    ]);

    if (!rawMaterial) {
      throw new NotFoundException('Raw material not found.');
    }

    const coaStatus = latestCoa?.status ?? CoaStatus.PENDING;
    const releaseStatus = this.calculateReleaseStatus(
      coaStatus,
      rawMaterial.analysisStatus,
      latestCoa?.expiryDate ?? null,
      latestCoa !== null,
    );

    await tx.rawMaterial.update({
      where: { id: rawMaterialId, factoryId },
      data: {
        coaStatus,
        releaseStatus,
      },
    });
  }

  private calculateReleaseStatus(
    coaStatus: CoaStatus,
    analysisStatus: AnalysisStatus,
    expiryDate: Date | null,
    hasCoaDocument: boolean,
  ): MaterialReleaseStatus {
    return resolveReleaseStatus(
      coaStatus,
      analysisStatus,
      expiryDate,
      hasCoaDocument,
    );
  }

  private async ensureRawMaterialExists(
    rawMaterialId: string,
    factoryId: string,
  ) {
    const material = await this.prisma.rawMaterial.findFirst({
      where: {
        id: rawMaterialId,
        factoryId,
        archivedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (!material) {
      throw new NotFoundException('Raw material not found.');
    }
  }
}

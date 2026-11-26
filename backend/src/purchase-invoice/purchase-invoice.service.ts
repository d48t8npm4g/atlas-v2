import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { Prisma, PurchaseInvoiceStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';
import { addQuantities } from '../shared/quantity.js';
import {
  normalizePagination,
  resolveCurrentPage,
} from '../shared/pagination.js';
import { CreatePurchaseInvoiceDto } from './dto/create-purchase-invoice.dto.js';

type PreparedLine = {
  rawMaterialId: string;
  quantity: number;
  unit: string;
  unitPrice: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  netAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  allocatedCosts: Prisma.Decimal;
};

type InvoiceFile = { mimetype: string; buffer: Buffer; originalname?: string };

const MAX_STORED_AMOUNT = new Prisma.Decimal('9999999999999999.99');

function invoiceKey(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('tr-TR');
}

function roundCurrency(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, 4);
}

function prepareAmounts(dto: CreatePurchaseInvoiceDto): {
  lines: PreparedLine[];
  netTotal: Prisma.Decimal;
  taxTotal: Prisma.Decimal;
  additionalCosts: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
} {
  const additionalCosts = new Prisma.Decimal(String(dto.additionalCosts ?? 0));
  if (
    additionalCosts.isNegative() ||
    additionalCosts.greaterThan(MAX_STORED_AMOUNT)
  ) {
    throw new BadRequestException(
      'Invoice additional costs exceed the supported amount.',
    );
  }
  const lines = dto.lines.map((line) => {
    const unitPrice = new Prisma.Decimal(String(line.unitPrice));
    const taxRate = new Prisma.Decimal(String(line.taxRate));
    if (
      !Number.isFinite(line.quantity) ||
      line.quantity <= 0 ||
      line.quantity > 1_000_000_000 ||
      unitPrice.isNegative() ||
      unitPrice.greaterThan(1_000_000_000) ||
      taxRate.isNegative() ||
      taxRate.greaterThan(100)
    ) {
      throw new BadRequestException(
        'Invoice line quantity, price, or tax rate is outside the supported range.',
      );
    }
    const netAmount = roundCurrency(
      new Prisma.Decimal(String(line.quantity)).mul(unitPrice),
    );
    return {
      rawMaterialId: line.rawMaterialId,
      quantity: line.quantity,
      unit: line.unit.trim(),
      unitPrice,
      taxRate,
      netAmount,
      taxAmount: roundCurrency(netAmount.mul(taxRate).div(100)),
      allocatedCosts: new Prisma.Decimal(0),
    };
  });
  const netTotal = lines.reduce(
    (total, line) => total.plus(line.netAmount),
    new Prisma.Decimal(0),
  );
  if (netTotal.isZero()) {
    throw new BadRequestException(
      'At least one invoice line must have a non-zero net amount.',
    );
  }

  const totalAdditionalCents = BigInt(additionalCosts.mul(100).toFixed(0));
  const allocatedCents = lines.map(() => 0n);
  const fractionalShares = lines.map((line, index) => {
    if (line.netAmount.isZero()) {
      return { index, fraction: new Prisma.Decimal(0) };
    }
    const exactCents = additionalCosts
      .mul(line.netAmount)
      .div(netTotal)
      .mul(100);
    const wholeCents = BigInt(exactCents.floor().toFixed(0));
    allocatedCents[index] = wholeCents;
    return {
      index,
      fraction: exactCents.minus(wholeCents.toString()),
    };
  });
  const allocatedTotalCents = allocatedCents.reduce(
    (total, cents) => total + cents,
    0n,
  );
  const remainingCents = Number(totalAdditionalCents - allocatedTotalCents);
  if (
    !Number.isSafeInteger(remainingCents) ||
    remainingCents < 0 ||
    remainingCents > lines.length
  ) {
    throw new BadRequestException(
      'Invoice additional cost allocation could not be balanced safely.',
    );
  }
  fractionalShares
    .filter(({ index }) => !lines[index]?.netAmount.isZero())
    .sort((left, right) => {
      const fractionOrder = right.fraction.comparedTo(left.fraction);
      return fractionOrder || left.index - right.index;
    })
    .slice(0, remainingCents)
    .forEach(({ index }) => {
      allocatedCents[index] = (allocatedCents[index] ?? 0n) + 1n;
    });
  lines.forEach((line, index) => {
    line.allocatedCosts = new Prisma.Decimal(
      (allocatedCents[index] ?? 0n).toString(),
    ).div(100);
  });

  const taxTotal = lines.reduce(
    (total, line) => total.plus(line.taxAmount),
    new Prisma.Decimal(0),
  );
  const grandTotal = netTotal.plus(taxTotal).plus(additionalCosts);
  if (
    [netTotal, taxTotal, grandTotal].some((amount) =>
      amount.greaterThan(MAX_STORED_AMOUNT),
    )
  ) {
    throw new BadRequestException(
      'Invoice total exceeds the supported amount range.',
    );
  }
  return {
    lines,
    netTotal,
    taxTotal,
    additionalCosts,
    grandTotal,
  };
}

@Injectable()
export class PurchaseInvoiceService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    factoryId = DEFAULT_FACTORY_ID,
    page?: string | number,
    limit?: string | number,
    status?: string,
    search?: string,
  ) {
    const { requestedPage, pageSize } = normalizePagination(page, limit);
    if (
      status &&
      !Object.values(PurchaseInvoiceStatus).includes(
        status as PurchaseInvoiceStatus,
      )
    ) {
      throw new BadRequestException('Purchase invoice status is invalid.');
    }
    const term = search?.trim().slice(0, 120);
    const where: Prisma.PurchaseInvoiceWhereInput = {
      factoryId,
      ...(status ? { status: status as PurchaseInvoiceStatus } : {}),
      ...(term
        ? {
            OR: [
              { supplier: { contains: term, mode: 'insensitive' } },
              { invoiceNo: { contains: term, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const snapshot = await this.prisma.$transaction(
      async (tx) => {
        const total = await tx.purchaseInvoice.count({ where });
        const totalPages = Math.ceil(total / pageSize);
        const currentPage = resolveCurrentPage(requestedPage, total, pageSize);
        const data = await tx.purchaseInvoice.findMany({
          where,
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
          include: { _count: { select: { lines: true } } },
        });
        return { total, totalPages, currentPage, data };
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

  async findOne(invoiceId: string, factoryId = DEFAULT_FACTORY_ID) {
    const invoice = await this.prisma.purchaseInvoice.findFirst({
      where: { id: invoiceId, factoryId },
      include: {
        lines: {
          orderBy: { id: 'asc' },
          include: {
            rawMaterial: {
              select: { id: true, lotNo: true, name: true, supplier: true },
            },
            stockMovement: { select: { id: true, createdAt: true } },
          },
        },
      },
    });
    if (!invoice) throw new NotFoundException('Purchase invoice not found.');
    return invoice;
  }

  async create(dto: CreatePurchaseInvoiceDto, factoryId = DEFAULT_FACTORY_ID) {
    const values = this.prepareInvoice(dto);
    await this.ensureMaterialsMatchSupplier(
      values.lines,
      values.supplierKey,
      factoryId,
    );
    try {
      return await this.prisma.purchaseInvoice.create({
        data: {
          factoryId,
          supplier: values.supplier,
          supplierKey: values.supplierKey,
          invoiceNo: values.invoiceNo,
          invoiceNoKey: values.invoiceNoKey,
          invoiceDate: values.invoiceDate,
          currency: values.currency,
          additionalCosts: values.additionalCosts,
          netTotal: values.netTotal,
          taxTotal: values.taxTotal,
          grandTotal: values.grandTotal,
          lines: {
            create: values.lines,
          },
        },
        include: { lines: true },
      });
    } catch (error) {
      if (this.isUniqueConstraintViolation(error)) {
        throw new ConflictException(
          'An invoice with this supplier and invoice number already exists in this factory.',
        );
      }
      throw error;
    }
  }

  async update(
    invoiceId: string,
    dto: CreatePurchaseInvoiceDto,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const values = this.prepareInvoice(dto);
    await this.ensureMaterialsMatchSupplier(
      values.lines,
      values.supplierKey,
      factoryId,
    );
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockInvoice(tx, invoiceId, factoryId);
        const current = await tx.purchaseInvoice.findFirst({
          where: { id: invoiceId, factoryId },
          select: { id: true, status: true },
        });
        if (!current)
          throw new NotFoundException('Purchase invoice not found.');
        if (current.status !== PurchaseInvoiceStatus.DRAFT) {
          throw new ConflictException('Only draft invoices can be edited.');
        }
        await tx.purchaseInvoiceLine.deleteMany({
          where: { purchaseInvoiceId: invoiceId },
        });
        return tx.purchaseInvoice.update({
          where: { id: invoiceId },
          data: {
            supplier: values.supplier,
            supplierKey: values.supplierKey,
            invoiceNo: values.invoiceNo,
            invoiceNoKey: values.invoiceNoKey,
            invoiceDate: values.invoiceDate,
            currency: values.currency,
            additionalCosts: values.additionalCosts,
            netTotal: values.netTotal,
            taxTotal: values.taxTotal,
            grandTotal: values.grandTotal,
            lines: { create: values.lines },
          },
          include: { lines: true },
        });
      });
    } catch (error) {
      if (this.isUniqueConstraintViolation(error)) {
        throw new ConflictException(
          'An invoice with this supplier and invoice number already exists in this factory.',
        );
      }
      throw error;
    }
  }

  async cancel(invoiceId: string, factoryId = DEFAULT_FACTORY_ID) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, invoiceId, factoryId);
      const invoice = await tx.purchaseInvoice.findFirst({
        where: { id: invoiceId, factoryId },
        select: { id: true, status: true },
      });
      if (!invoice) throw new NotFoundException('Purchase invoice not found.');
      if (invoice.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new ConflictException(
          'Only draft invoices can be cancelled. Posted invoices require a reviewed corrective document.',
        );
      }
      return tx.purchaseInvoice.update({
        where: { id: invoiceId },
        data: {
          status: PurchaseInvoiceStatus.CANCELLED,
          cancelledAt: new Date(),
        },
      });
    });
  }

  async post(
    invoiceId: string,
    idempotencyKey: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const key = idempotencyKey.toLowerCase();
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ invoiceId, factoryId, operation: 'post' }))
      .digest('hex');
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockInvoice(tx, invoiceId, factoryId);
        const invoice = await tx.purchaseInvoice.findFirst({
          where: { id: invoiceId, factoryId },
          include: {
            lines: {
              orderBy: { rawMaterialId: 'asc' },
              include: {
                rawMaterial: {
                  select: {
                    id: true,
                    supplier: true,
                    unit: true,
                    quantity: true,
                    remaining: true,
                    reserved: true,
                    archivedAt: true,
                  },
                },
              },
            },
          },
        });
        if (!invoice)
          throw new NotFoundException('Purchase invoice not found.');
        if (invoice.status === PurchaseInvoiceStatus.POSTED) {
          if (invoice.postingKey === key) return invoice;
          throw new ConflictException('This invoice has already been posted.');
        }
        if (invoice.status !== PurchaseInvoiceStatus.DRAFT) {
          throw new ConflictException('A cancelled invoice cannot be posted.');
        }
        if (!invoice.documentFile) {
          throw new BadRequestException(
            'Attach the supplier invoice file before posting it.',
          );
        }
        if (invoice.lines.length === 0) {
          throw new BadRequestException('An invoice needs at least one line.');
        }

        for (const line of invoice.lines) {
          await this.lockRawMaterial(tx, line.rawMaterialId, factoryId);
          const material = line.rawMaterial;
          if (material.archivedAt) {
            throw new ConflictException(
              `Raw material lot ${line.rawMaterialId} is archived.`,
            );
          }
          if (invoiceKey(material.supplier) !== invoice.supplierKey) {
            throw new BadRequestException(
              'Every invoice line must belong to a raw material from the invoice supplier.',
            );
          }
          if (line.unit !== material.unit) {
            throw new BadRequestException(
              `Unit mismatch for lot ${line.rawMaterialId}: expected ${material.unit}.`,
            );
          }

          const newQuantity = addQuantities(material.quantity, line.quantity);
          const newRemaining = addQuantities(material.remaining, line.quantity);
          if (!Number.isFinite(newQuantity) || !Number.isFinite(newRemaining)) {
            throw new BadRequestException(
              'This invoice would exceed the supported stock quantity range.',
            );
          }
          const stockUpdate = await tx.rawMaterial.updateMany({
            where: {
              id: line.rawMaterialId,
              factoryId,
              archivedAt: null,
              unit: line.unit,
              quantity: material.quantity,
              remaining: material.remaining,
              reserved: material.reserved,
            },
            data: { quantity: newQuantity, remaining: newRemaining },
          });
          if (stockUpdate.count !== 1) {
            throw new ConflictException(
              'Stock changed while posting the invoice. Refresh and retry.',
            );
          }

          const idempotencyKeyForLine = randomUUID();
          const movement = await tx.stockMovement.create({
            data: {
              idempotencyKey: idempotencyKeyForLine,
              requestHash: createHash('sha256')
                .update(`${requestHash}:${line.id}`)
                .digest('hex'),
              rawMaterialId: line.rawMaterialId,
              type: 'IN',
              quantity: line.quantity,
              unit: line.unit,
              referenceNo: invoice.invoiceNo,
              reason: `Purchase invoice ${invoice.invoiceNo}`,
              notes: `Supplier: ${invoice.supplier}; invoice total: ${invoice.grandTotal.toFixed(2)} ${invoice.currency}; net line cost including allocated charges: ${line.netAmount.plus(line.allocatedCosts).toFixed(2)} ${invoice.currency}.`,
              balanceBefore: {
                total: material.quantity,
                available: material.remaining,
                reserved: material.reserved,
              },
              balanceAfter: {
                total: newQuantity,
                available: newRemaining,
                reserved: material.reserved,
              },
              movementDate: invoice.invoiceDate,
            },
          });
          await tx.purchaseInvoiceLine.update({
            where: { id: line.id },
            data: { stockMovementId: movement.id },
          });
        }

        return tx.purchaseInvoice.update({
          where: { id: invoiceId },
          data: {
            status: PurchaseInvoiceStatus.POSTED,
            postingKey: key,
            postedAt: new Date(),
          },
          include: { lines: true },
        });
      });
    } catch (error) {
      if (this.isUniqueConstraintViolation(error)) {
        throw new ConflictException(
          'This invoice posting key has already been used.',
        );
      }
      throw error;
    }
  }

  async uploadFile(
    invoiceId: string,
    file: InvoiceFile,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const current = await this.findOne(invoiceId, factoryId);
    if (current.status !== PurchaseInvoiceStatus.DRAFT) {
      throw new ConflictException(
        'Only draft invoices can receive an attachment.',
      );
    }
    const extension = this.getExtensionFromSignature(file.buffer);
    const extensionsByMime: Record<string, string> = {
      'application/pdf': '.pdf',
      'image/png': '.png',
      'image/jpeg': '.jpg',
    };
    if (
      !extension ||
      (file.mimetype !== 'application/octet-stream' &&
        extensionsByMime[file.mimetype] !== extension)
    ) {
      throw new BadRequestException(
        'Only valid PDF, PNG, or JPEG invoice files can be attached.',
      );
    }

    const filename = `${randomUUID()}${extension}`;
    const directory = this.getUploadDirectory();
    const filePath = join(directory, filename);
    await mkdir(directory, { recursive: true });
    try {
      await writeFile(filePath, file.buffer, { flag: 'wx' });
    } catch (error) {
      await this.removeFile(filePath, filename);
      throw error;
    }

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await this.lockInvoice(tx, invoiceId, factoryId);
        const locked = await tx.purchaseInvoice.findFirst({
          where: { id: invoiceId, factoryId },
          select: { id: true, status: true, documentFile: true },
        });
        if (!locked) throw new NotFoundException('Purchase invoice not found.');
        if (locked.status !== PurchaseInvoiceStatus.DRAFT) {
          throw new ConflictException(
            'Only draft invoices can receive an attachment.',
          );
        }
        const name = this.safeOriginalName(
          file.originalname || 'supplier-invoice',
          extension,
        );
        const invoice = await tx.purchaseInvoice.update({
          where: { id: invoiceId },
          data: { documentName: name, documentFile: filename },
        });
        return { invoice, previousFile: locked.documentFile };
      });
      if (updated.previousFile) {
        await this.removeFile(
          join(directory, updated.previousFile),
          updated.previousFile,
        );
      }
      return updated.invoice;
    } catch (error) {
      await this.removeFile(filePath, filename);
      throw error;
    }
  }

  async getFileForDownload(invoiceId: string, factoryId = DEFAULT_FACTORY_ID) {
    const invoice = await this.findOne(invoiceId, factoryId);
    if (!invoice.documentFile) {
      throw new NotFoundException('No supplier invoice file was uploaded.');
    }
    const filename = invoice.documentFile;
    if (basename(filename) !== filename || filename.includes('..')) {
      throw new NotFoundException('Invoice file not found.');
    }
    const extension = extname(filename).toLowerCase();
    if (!['.pdf', '.png', '.jpg'].includes(extension)) {
      throw new NotFoundException('Invoice file not found.');
    }
    let fileHandle: Awaited<ReturnType<typeof open>>;
    try {
      fileHandle = await open(join(this.getUploadDirectory(), filename), 'r');
    } catch {
      throw new NotFoundException('Invoice file not found.');
    }
    try {
      if (!(await fileHandle.stat()).isFile()) {
        throw new NotFoundException('Invoice file not found.');
      }
      return {
        stream: fileHandle.createReadStream({ autoClose: true }),
        downloadName: this.safeOriginalName(
          invoice.documentName || 'supplier-invoice',
          extension,
        ),
      };
    } catch (error) {
      await fileHandle.close().catch(() => undefined);
      if (error instanceof NotFoundException) throw error;
      throw new NotFoundException('Invoice file not found.');
    }
  }

  private prepareInvoice(dto: CreatePurchaseInvoiceDto) {
    const supplier = dto.supplier.trim().replace(/\s+/g, ' ');
    const invoiceNo = dto.invoiceNo.trim();
    const supplierKey = invoiceKey(supplier);
    const invoiceNoKey = invoiceKey(invoiceNo);
    if (!supplierKey || !invoiceNoKey) {
      throw new BadRequestException(
        'Supplier and invoice number are required.',
      );
    }
    const invoiceDate = new Date(`${dto.invoiceDate}T00:00:00.000Z`);
    if (
      !Number.isFinite(invoiceDate.getTime()) ||
      invoiceDate.toISOString().slice(0, 10) !== dto.invoiceDate
    ) {
      throw new BadRequestException(
        'Invoice date must be a valid YYYY-MM-DD date.',
      );
    }
    const rawMaterialIds = dto.lines.map((line) => line.rawMaterialId);
    if (new Set(rawMaterialIds).size !== rawMaterialIds.length) {
      throw new BadRequestException(
        'Each raw material lot can appear only once on an invoice.',
      );
    }
    const amounts = prepareAmounts(dto);
    return {
      supplier,
      supplierKey,
      invoiceNo,
      invoiceNoKey,
      invoiceDate,
      currency: (dto.currency || 'TRY').toUpperCase(),
      ...amounts,
    };
  }

  private async ensureMaterialsMatchSupplier(
    lines: PreparedLine[],
    supplierKey: string,
    factoryId: string,
  ) {
    const materials = await this.prisma.rawMaterial.findMany({
      where: {
        id: { in: lines.map((line) => line.rawMaterialId) },
        factoryId,
        archivedAt: null,
      },
      select: { id: true, supplier: true, unit: true },
    });
    const byId = new Map(materials.map((material) => [material.id, material]));
    for (const line of lines) {
      const material = byId.get(line.rawMaterialId);
      if (!material) {
        throw new NotFoundException(
          `Raw material lot ${line.rawMaterialId} was not found in this factory.`,
        );
      }
      if (invoiceKey(material.supplier) !== supplierKey) {
        throw new BadRequestException(
          'Every invoice line must belong to a raw material from the invoice supplier.',
        );
      }
      if (material.unit !== line.unit) {
        throw new BadRequestException(
          `Unit mismatch for lot ${line.rawMaterialId}: expected ${material.unit}.`,
        );
      }
    }
  }

  private async lockInvoice(
    tx: Prisma.TransactionClient,
    invoiceId: string,
    factoryId: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "PurchaseInvoice"
      WHERE "id" = ${invoiceId} AND "factoryId" = ${factoryId}
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Purchase invoice not found.');
    }
  }

  private async lockRawMaterial(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
    factoryId: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "RawMaterial"
      WHERE "id" = ${rawMaterialId} AND "factoryId" = ${factoryId}
        AND "archivedAt" IS NULL
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('Raw material lot not found.');
    }
  }

  private isUniqueConstraintViolation(error: unknown) {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    );
  }

  private getExtensionFromSignature(buffer: Buffer): string | null {
    if (buffer.subarray(0, 5).toString() === '%PDF-') return '.pdf';
    if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
      return '.png';
    }
    if (buffer.subarray(0, 3).toString('hex') === 'ffd8ff') return '.jpg';
    return null;
  }

  private safeOriginalName(value: string, extension: string): string {
    const normalized = basename(value || 'supplier-invoice')
      .normalize('NFC')
      // eslint-disable-next-line no-control-regex -- Strip control characters from stored download names.
      .replace(/[\\/:\u0000-\u001f\u007f]/g, '_')
      .trim();
    const name = normalized.replace(/\.[^.]*$/, '').slice(0, 160);
    return `${name || 'supplier-invoice'}${extension}`;
  }

  private getUploadDirectory() {
    return (
      process.env.PURCHASE_INVOICE_UPLOAD_DIR?.trim() ||
      join(process.cwd(), 'uploads', 'purchase-invoices')
    );
  }

  private async removeFile(path: string, filename: string) {
    if (basename(filename) !== filename || filename.includes('..')) return;
    await rm(path, { force: true }).catch(() => undefined);
  }
}

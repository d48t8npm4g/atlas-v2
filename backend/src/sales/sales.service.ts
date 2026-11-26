import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  FinishedProductStatus,
  Prisma,
  SalesInvoiceStatus,
} from '../generated/prisma/client.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  addQuantities,
  quantityIsLessThan,
  subtractQuantities,
} from '../shared/quantity.js';
import {
  normalizePagination,
  resolveCurrentPage,
} from '../shared/pagination.js';
import {
  CreateSalesInvoiceDto,
  CreateSalesReturnDto,
} from './dto/sales-invoice.dto.js';

const MAX_AMOUNT = new Prisma.Decimal('9999999999999999.99');

type PreparedLine = {
  finishedProductLotId: string;
  quantity: number;
  unit: string;
  unitPrice: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  netAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
};

function roundCurrency(value: Prisma.Decimal) {
  return value.toDecimalPlaces(2, 4);
}

function invoiceNumberKey(value: string) {
  return value
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('tr-TR');
}

function requestHash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

@Injectable()
export class SalesService {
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
      !Object.values(SalesInvoiceStatus).includes(status as SalesInvoiceStatus)
    ) {
      throw new BadRequestException('Sales invoice status is invalid.');
    }
    const term = search?.trim().slice(0, 120);
    const where: Prisma.SalesInvoiceWhereInput = {
      factoryId,
      ...(status ? { status: status as SalesInvoiceStatus } : {}),
      ...(term
        ? {
            OR: [
              { invoiceNo: { contains: term, mode: 'insensitive' } },
              { customerName: { contains: term, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const snapshot = await this.prisma.$transaction(
      async (tx) => {
        const total = await tx.salesInvoice.count({ where });
        const totalPages = Math.ceil(total / pageSize);
        const currentPage = resolveCurrentPage(requestedPage, total, pageSize);
        const data = await tx.salesInvoice.findMany({
          where,
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
          include: {
            _count: { select: { lines: true, returns: true } },
          },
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

  async availableLots(factoryId = DEFAULT_FACTORY_ID) {
    const lots = await this.prisma.finishedProductLot.findMany({
      where: {
        factoryId,
        qualityStatus: FinishedProductStatus.AVAILABLE,
      },
      orderBy: [{ productName: 'asc' }, { lotNo: 'asc' }],
      select: {
        id: true,
        lotNo: true,
        productName: true,
        unit: true,
        qualityStatus: true,
        stockMovements: {
          orderBy: { ledgerSequence: 'desc' },
          take: 1,
          select: { balanceAfter: true },
        },
      },
    });
    return {
      data: lots
        .map(({ stockMovements, ...lot }) => ({
          ...lot,
          availableQuantity: stockMovements[0]?.balanceAfter ?? 0,
        }))
        .filter((lot) => lot.availableQuantity > 0),
    };
  }

  async findOne(invoiceId: string, factoryId = DEFAULT_FACTORY_ID) {
    const invoice = await this.prisma.salesInvoice.findFirst({
      where: { id: invoiceId, factoryId },
      include: {
        lines: {
          orderBy: [{ id: 'asc' }],
          include: {
            finishedProductLot: {
              select: { id: true, lotNo: true, productName: true, unit: true },
            },
            stockMovement: {
              select: {
                id: true,
                movementType: true,
                quantity: true,
                balanceBefore: true,
                balanceAfter: true,
                createdAt: true,
              },
            },
            returnLines: {
              orderBy: [{ salesReturn: { createdAt: 'desc' } }, { id: 'desc' }],
              include: {
                salesReturn: {
                  select: {
                    id: true,
                    note: true,
                    createdAt: true,
                    actorId: true,
                    netTotal: true,
                    taxTotal: true,
                    grandTotal: true,
                  },
                },
                stockMovement: {
                  select: {
                    id: true,
                    movementType: true,
                    quantity: true,
                    balanceBefore: true,
                    balanceAfter: true,
                    createdAt: true,
                  },
                },
              },
            },
          },
        },
        returns: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: {
            lines: {
              include: {
                salesInvoiceLine: {
                  select: {
                    id: true,
                    finishedProductLotId: true,
                    unit: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!invoice) throw new NotFoundException('Sales invoice not found.');
    return invoice;
  }

  async create(
    dto: CreateSalesInvoiceDto,
    factoryId = DEFAULT_FACTORY_ID,
    actorId?: string,
  ) {
    const values = this.prepareInvoice(dto);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const lines = await this.prepareLines(tx, values.lines, factoryId);
        return tx.salesInvoice.create({
          data: {
            factoryId,
            invoiceNo: values.invoiceNo,
            invoiceNoKey: invoiceNumberKey(values.invoiceNo),
            customerName: values.customerName,
            customerTaxId: values.customerTaxId,
            customerEmail: values.customerEmail,
            invoiceDate: values.invoiceDate,
            currency: values.currency,
            netTotal: values.netTotal,
            taxTotal: values.taxTotal,
            grandTotal: values.grandTotal,
            createdById: actorId,
            lines: { create: lines },
          },
          include: {
            lines: {
              include: {
                finishedProductLot: {
                  select: {
                    id: true,
                    lotNo: true,
                    productName: true,
                    unit: true,
                  },
                },
              },
            },
          },
        });
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(
          'A sales invoice with this number already exists in this factory.',
        );
      }
      throw error;
    }
  }

  async update(
    invoiceId: string,
    dto: CreateSalesInvoiceDto,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const values = this.prepareInvoice(dto);
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockInvoice(tx, invoiceId, factoryId);
        const current = await tx.salesInvoice.findFirst({
          where: { id: invoiceId, factoryId },
          select: { id: true, status: true },
        });
        if (!current) throw new NotFoundException('Sales invoice not found.');
        if (current.status !== SalesInvoiceStatus.DRAFT) {
          throw new ConflictException(
            'Only draft sales invoices can be edited.',
          );
        }
        const lines = await this.prepareLines(tx, values.lines, factoryId);
        await tx.salesInvoiceLine.deleteMany({
          where: { salesInvoiceId: invoiceId },
        });
        return tx.salesInvoice.update({
          where: { id: invoiceId },
          data: {
            invoiceNo: values.invoiceNo,
            invoiceNoKey: invoiceNumberKey(values.invoiceNo),
            customerName: values.customerName,
            customerTaxId: values.customerTaxId,
            customerEmail: values.customerEmail,
            invoiceDate: values.invoiceDate,
            currency: values.currency,
            netTotal: values.netTotal,
            taxTotal: values.taxTotal,
            grandTotal: values.grandTotal,
            lines: { create: lines },
          },
          include: {
            lines: {
              include: {
                finishedProductLot: {
                  select: {
                    id: true,
                    lotNo: true,
                    productName: true,
                    unit: true,
                  },
                },
              },
            },
          },
        });
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(
          'A sales invoice with this number already exists in this factory.',
        );
      }
      throw error;
    }
  }

  async cancel(invoiceId: string, factoryId = DEFAULT_FACTORY_ID) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, invoiceId, factoryId);
      const invoice = await tx.salesInvoice.findFirst({
        where: { id: invoiceId, factoryId },
        select: { id: true, status: true },
      });
      if (!invoice) throw new NotFoundException('Sales invoice not found.');
      if (invoice.status !== SalesInvoiceStatus.DRAFT) {
        throw new ConflictException(
          'Only draft sales invoices can be cancelled; posted invoices require a linked return.',
        );
      }
      return tx.salesInvoice.update({
        where: { id: invoiceId },
        data: { status: SalesInvoiceStatus.CANCELLED, cancelledAt: new Date() },
      });
    });
  }

  async post(
    invoiceId: string,
    idempotencyKey: string,
    actorId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const key = idempotencyKey.toLowerCase();
    const hash = requestHash({ invoiceId, factoryId, operation: 'sales-post' });
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockInvoice(tx, invoiceId, factoryId);
        const invoice = await tx.salesInvoice.findFirst({
          where: { id: invoiceId, factoryId },
          include: {
            lines: {
              orderBy: [{ finishedProductLotId: 'asc' }, { id: 'asc' }],
              include: {
                finishedProductLot: {
                  select: {
                    id: true,
                    factoryId: true,
                    qualityStatus: true,
                    unit: true,
                  },
                },
              },
            },
          },
        });
        if (!invoice) throw new NotFoundException('Sales invoice not found.');
        if (invoice.status === SalesInvoiceStatus.POSTED) {
          if (invoice.postingKey === key) return invoice;
          throw new ConflictException(
            'This sales invoice has already been posted.',
          );
        }
        if (invoice.status !== SalesInvoiceStatus.DRAFT) {
          throw new ConflictException(
            'A cancelled sales invoice cannot be posted.',
          );
        }
        if (invoice.lines.length === 0) {
          throw new BadRequestException(
            'A sales invoice needs at least one line.',
          );
        }

        const balances = new Map<string, number>();
        for (const line of invoice.lines) {
          await this.lockFinishedLot(tx, line.finishedProductLotId, factoryId);
          const lot = await tx.finishedProductLot.findFirst({
            where: { id: line.finishedProductLotId, factoryId },
            select: { id: true, unit: true, qualityStatus: true },
          });
          if (!lot || lot.qualityStatus !== FinishedProductStatus.AVAILABLE) {
            throw new ConflictException(
              `Finished product lot ${line.finishedProductLotId} is not quality-released.`,
            );
          }
          if (
            lot.unit !== line.unit ||
            line.finishedProductLot.unit !== line.unit
          ) {
            throw new BadRequestException(
              `Unit mismatch for finished product lot ${line.finishedProductLotId}.`,
            );
          }
          if (!balances.has(lot.id)) {
            balances.set(lot.id, await this.currentBalance(tx, lot.id));
          }
          const currentBalance = balances.get(lot.id) ?? 0;
          if (quantityIsLessThan(currentBalance, line.quantity)) {
            throw new ConflictException(
              `Insufficient finished product stock for lot ${line.finishedProductLotId}.`,
            );
          }
          balances.set(
            lot.id,
            subtractQuantities(currentBalance, line.quantity),
          );
        }

        const postedAt = new Date();
        await tx.salesInvoice.update({
          where: { id: invoice.id },
          data: {
            status: SalesInvoiceStatus.POSTED,
            postingKey: key,
            postedAt,
            postedById: actorId,
          },
        });

        const lotBalances = new Map<string, number>();
        for (const line of invoice.lines) {
          const balanceBefore = lotBalances.has(line.finishedProductLotId)
            ? lotBalances.get(line.finishedProductLotId)!
            : await this.currentBalance(tx, line.finishedProductLotId);
          const balanceAfter = subtractQuantities(balanceBefore, line.quantity);
          lotBalances.set(line.finishedProductLotId, balanceAfter);
          await tx.finishedProductStockMovement.create({
            data: {
              factoryId,
              lotId: line.finishedProductLotId,
              salesInvoiceLineId: line.id,
              idempotencyKey: `sales-post:${invoice.id}:${line.id}`,
              requestHash: requestHash({
                hash,
                lineId: line.id,
                quantity: line.quantity,
              }),
              movementType: 'SALE',
              quantity: line.quantity,
              unit: line.unit,
              balanceBefore,
              balanceAfter,
              actorId,
              note: `Sales invoice ${invoice.invoiceNo}`,
              createdAt: postedAt,
            },
          });
        }

        return tx.salesInvoice.findUniqueOrThrow({
          where: { id: invoice.id },
          include: {
            lines: {
              orderBy: [{ id: 'asc' }],
              include: {
                finishedProductLot: {
                  select: {
                    id: true,
                    lotNo: true,
                    productName: true,
                    unit: true,
                  },
                },
                stockMovement: {
                  select: {
                    id: true,
                    movementType: true,
                    quantity: true,
                    balanceBefore: true,
                    balanceAfter: true,
                    createdAt: true,
                  },
                },
              },
            },
          },
        });
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(
          'This sales posting key has already been used.',
        );
      }
      throw error;
    }
  }

  async createReturn(
    invoiceId: string,
    dto: CreateSalesReturnDto,
    actorId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const note = dto.note.trim();
    const lines = [...dto.lines].sort((a, b) =>
      a.salesInvoiceLineId.localeCompare(b.salesInvoiceLineId),
    );
    if (
      !note ||
      note.length > 500 ||
      lines.length === 0 ||
      lines.length > 100 ||
      new Set(lines.map((line) => line.salesInvoiceLineId)).size !==
        lines.length
    ) {
      throw new BadRequestException(
        'Return note and unique invoice lines are required.',
      );
    }
    for (const line of lines) {
      if (
        !Number.isFinite(line.quantity) ||
        line.quantity <= 0 ||
        line.quantity > 1_000_000_000
      ) {
        throw new BadRequestException(
          'Return quantities must be positive finite numbers.',
        );
      }
    }
    const key = dto.idempotencyKey.toLowerCase();
    const hash = requestHash({ invoiceId, factoryId, note, lines });

    return this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, invoiceId, factoryId);
      const existing = await tx.salesReturn.findUnique({
        where: { idempotencyKey: key },
        select: { id: true, factoryId: true, requestHash: true },
      });
      if (existing) {
        if (existing.factoryId !== factoryId || existing.requestHash !== hash) {
          throw new ConflictException(
            'This return key was already used for different data.',
          );
        }
        return tx.salesReturn.findUniqueOrThrow({
          where: { id: existing.id },
          include: { lines: true },
        });
      }

      const invoice = await tx.salesInvoice.findFirst({
        where: { id: invoiceId, factoryId },
        select: { id: true, status: true },
      });
      if (!invoice) throw new NotFoundException('Sales invoice not found.');
      if (invoice.status !== SalesInvoiceStatus.POSTED) {
        throw new ConflictException(
          'Only posted sales invoices can receive returns.',
        );
      }

      const prepared: {
        originalLine: {
          id: string;
          quantity: number;
          unit: string;
          unitPrice: Prisma.Decimal;
          taxRate: Prisma.Decimal;
          finishedProductLotId: string;
          finishedProductLot: {
            factoryId: string;
            unit: string;
            qualityStatus: FinishedProductStatus;
          };
        };
        quantity: number;
        netAmount: Prisma.Decimal;
        taxAmount: Prisma.Decimal;
      }[] = [];
      for (const input of lines) {
        const originalLine = await tx.salesInvoiceLine.findFirst({
          where: { id: input.salesInvoiceLineId, salesInvoiceId: invoiceId },
          include: {
            finishedProductLot: {
              select: { factoryId: true, unit: true, qualityStatus: true },
            },
          },
        });
        if (!originalLine)
          throw new NotFoundException('Sales invoice line not found.');
        if (
          originalLine.finishedProductLot.factoryId !== factoryId ||
          originalLine.finishedProductLot.qualityStatus !==
            FinishedProductStatus.AVAILABLE ||
          originalLine.unit !== originalLine.finishedProductLot.unit
        ) {
          throw new ConflictException(
            'The original finished product lot is not eligible for return.',
          );
        }
        const returned = await tx.salesReturnLine.aggregate({
          where: { salesInvoiceLineId: originalLine.id },
          _sum: { quantity: true },
        });
        const remaining = subtractQuantities(
          originalLine.quantity,
          returned._sum.quantity ?? 0,
        );
        if (quantityIsLessThan(remaining, input.quantity)) {
          throw new ConflictException(
            'Return quantity exceeds the unreturned sold quantity.',
          );
        }
        const netAmount = roundCurrency(
          new Prisma.Decimal(String(input.quantity)).mul(
            originalLine.unitPrice,
          ),
        );
        const taxAmount = roundCurrency(
          netAmount.mul(originalLine.taxRate).div(100),
        );
        prepared.push({
          originalLine,
          quantity: input.quantity,
          netAmount,
          taxAmount,
        });
      }
      prepared.sort(
        (left, right) =>
          left.originalLine.finishedProductLotId.localeCompare(
            right.originalLine.finishedProductLotId,
          ) || left.originalLine.id.localeCompare(right.originalLine.id),
      );

      const netTotal = prepared.reduce(
        (sum, line) => sum.plus(line.netAmount),
        new Prisma.Decimal(0),
      );
      const taxTotal = prepared.reduce(
        (sum, line) => sum.plus(line.taxAmount),
        new Prisma.Decimal(0),
      );
      const grandTotal = netTotal.plus(taxTotal);
      if (
        [netTotal, taxTotal, grandTotal].some((amount) =>
          amount.greaterThan(MAX_AMOUNT),
        )
      ) {
        throw new BadRequestException(
          'Return total exceeds the supported amount range.',
        );
      }
      const salesReturn = await tx.salesReturn.create({
        data: {
          factoryId,
          salesInvoiceId: invoiceId,
          idempotencyKey: key,
          requestHash: hash,
          note,
          actorId,
          netTotal,
          taxTotal,
          grandTotal,
        },
      });

      const balances = new Map<string, number>();
      for (const line of prepared) {
        const original = line.originalLine;
        await this.lockFinishedLot(
          tx,
          original.finishedProductLotId,
          factoryId,
        );
        const balanceBefore = balances.has(original.finishedProductLotId)
          ? balances.get(original.finishedProductLotId)!
          : await this.currentBalance(tx, original.finishedProductLotId);
        const balanceAfter = addQuantities(balanceBefore, line.quantity);
        if (!Number.isFinite(balanceAfter)) {
          throw new BadRequestException(
            'Returned stock exceeds the supported quantity range.',
          );
        }
        balances.set(original.finishedProductLotId, balanceAfter);
        const returnLine = await tx.salesReturnLine.create({
          data: {
            salesReturnId: salesReturn.id,
            salesInvoiceLineId: original.id,
            quantity: line.quantity,
            unitPrice: original.unitPrice,
            taxRate: original.taxRate,
            netAmount: line.netAmount,
            taxAmount: line.taxAmount,
          },
        });
        await tx.finishedProductStockMovement.create({
          data: {
            factoryId,
            lotId: original.finishedProductLotId,
            salesReturnLineId: returnLine.id,
            idempotencyKey: `sales-return:${key}:${original.id}`,
            requestHash: requestHash({
              hash,
              lineId: original.id,
              quantity: line.quantity,
            }),
            movementType: 'RETURN',
            quantity: line.quantity,
            unit: original.unit,
            balanceBefore,
            balanceAfter,
            actorId,
            note,
          },
        });
      }
      return tx.salesReturn.findUniqueOrThrow({
        where: { id: salesReturn.id },
        include: { lines: true },
      });
    });
  }

  private prepareInvoice(dto: CreateSalesInvoiceDto) {
    const invoiceNo = dto.invoiceNo.trim();
    const customerName = dto.customerName.trim();
    const currency = (dto.currency || 'TRY').trim().toUpperCase();
    const invoiceDate = new Date(dto.invoiceDate);
    if (
      !invoiceNo ||
      invoiceNo.length > 100 ||
      !customerName ||
      customerName.length > 200 ||
      !Number.isFinite(invoiceDate.getTime())
    ) {
      throw new BadRequestException(
        'Invoice number, customer, and date are required.',
      );
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new BadRequestException('Currency must be a 3-letter code.');
    }
    const lines: PreparedLine[] = dto.lines.map((line) => {
      if (
        !Number.isFinite(line.quantity) ||
        line.quantity <= 0 ||
        line.quantity > 1_000_000_000 ||
        !Number.isFinite(line.unitPrice) ||
        line.unitPrice < 0 ||
        line.unitPrice > 1_000_000_000 ||
        !Number.isFinite(line.taxRate) ||
        line.taxRate < 0 ||
        line.taxRate > 100
      ) {
        throw new BadRequestException(
          'Sales line quantity, price, or tax rate is invalid.',
        );
      }
      if (!line.unit.trim() || line.unit.trim().length > 24) {
        throw new BadRequestException(
          'Sales line unit is required and must be 24 characters or fewer.',
        );
      }
      const unitPrice = new Prisma.Decimal(
        String(line.unitPrice),
      ).toDecimalPlaces(4, 4);
      const taxRate = new Prisma.Decimal(String(line.taxRate)).toDecimalPlaces(
        3,
        4,
      );
      const netAmount = roundCurrency(
        new Prisma.Decimal(String(line.quantity)).mul(unitPrice),
      );
      const taxAmount = roundCurrency(netAmount.mul(taxRate).div(100));
      return {
        finishedProductLotId: line.finishedProductLotId,
        quantity: line.quantity,
        unit: line.unit.trim(),
        unitPrice,
        taxRate,
        netAmount,
        taxAmount,
      };
    });
    if (lines.length === 0 || lines.length > 100) {
      throw new BadRequestException(
        'A sales invoice must have between 1 and 100 lines.',
      );
    }
    const netTotal = lines.reduce(
      (sum, line) => sum.plus(line.netAmount),
      new Prisma.Decimal(0),
    );
    const taxTotal = lines.reduce(
      (sum, line) => sum.plus(line.taxAmount),
      new Prisma.Decimal(0),
    );
    const grandTotal = netTotal.plus(taxTotal);
    if (
      [netTotal, taxTotal, grandTotal].some((amount) =>
        amount.greaterThan(MAX_AMOUNT),
      )
    ) {
      throw new BadRequestException(
        'Sales invoice total exceeds the supported amount range.',
      );
    }
    return {
      invoiceNo,
      customerName,
      customerTaxId: dto.customerTaxId?.trim() || null,
      customerEmail: dto.customerEmail?.trim().toLowerCase() || null,
      invoiceDate,
      currency,
      lines,
      netTotal,
      taxTotal,
      grandTotal,
    };
  }

  private async prepareLines(
    tx: Prisma.TransactionClient,
    lines: PreparedLine[],
    factoryId: string,
  ) {
    const prepared: (PreparedLine & { finishedProductLotId: string })[] = [];
    for (const line of lines) {
      const lot = await tx.finishedProductLot.findFirst({
        where: { id: line.finishedProductLotId, factoryId },
        select: { id: true, unit: true, qualityStatus: true },
      });
      if (!lot) throw new NotFoundException('Finished product lot not found.');
      if (lot.qualityStatus !== FinishedProductStatus.AVAILABLE) {
        throw new ConflictException(
          'Only quality-released finished product lots can be sold.',
        );
      }
      if (line.unit !== lot.unit) {
        throw new BadRequestException(`Unit mismatch for lot ${lot.id}.`);
      }
      prepared.push(line);
    }
    return prepared;
  }

  private async currentBalance(tx: Prisma.TransactionClient, lotId: string) {
    const last = await tx.finishedProductStockMovement.findFirst({
      where: { lotId },
      orderBy: { ledgerSequence: 'desc' },
      select: { balanceAfter: true },
    });
    return last?.balanceAfter ?? 0;
  }

  private async lockInvoice(
    tx: Prisma.TransactionClient,
    invoiceId: string,
    factoryId: string,
  ) {
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "SalesInvoice"
      WHERE "id" = ${invoiceId} AND "factoryId" = ${factoryId}
      FOR UPDATE
    `;
  }

  private async lockFinishedLot(
    tx: Prisma.TransactionClient,
    lotId: string,
    factoryId: string,
  ) {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "FinishedProductLot"
      WHERE "id" = ${lotId} AND "factoryId" = ${factoryId}
      FOR UPDATE
    `;
    if (locked.length !== 1)
      throw new NotFoundException('Finished product lot not found.');
  }

  private isUniqueViolation(error: unknown) {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }
}

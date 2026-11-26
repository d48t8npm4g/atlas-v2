import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  Prisma,
  ProductionBatchStatus,
  ProductionMaterialCostStatus,
  PurchaseInvoiceStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';
import { CreateProductionBatchExpenseDto } from './dto/create-production-batch-expense.dto.js';
import { ReverseProductionBatchExpenseDto } from './dto/reverse-production-batch-expense.dto.js';

const MAX_COST_SOURCES = 1000;
const MAX_STORED_AMOUNT = new Prisma.Decimal('9999999999999999.99');
const MAX_STORED_UNIT_COST = new Prisma.Decimal('9999999999.99999999');

function roundCurrency(value: Prisma.Decimal) {
  return value.toDecimalPlaces(2, 4);
}

function normalizeSourceReference(value: string) {
  const normalized = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  return {
    sourceReference: normalized,
    sourceKey: normalized.toLocaleUpperCase('tr-TR'),
  };
}

function requestHash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

export async function snapshotRawMaterialCost(
  tx: Prisma.TransactionClient,
  input: {
    rawMaterialId: string;
    factoryId: string;
    quantityUsed: number;
    unit: string;
    usedAt: Date;
  },
) {
  const lines = await tx.purchaseInvoiceLine.findMany({
    where: {
      rawMaterialId: input.rawMaterialId,
      unit: input.unit,
      purchaseInvoice: {
        is: {
          factoryId: input.factoryId,
          status: PurchaseInvoiceStatus.POSTED,
          postedAt: { lte: input.usedAt },
        },
      },
    },
    orderBy: [{ purchaseInvoice: { postedAt: 'asc' } }, { id: 'asc' }],
    select: {
      id: true,
      quantity: true,
      unit: true,
      netAmount: true,
      allocatedCosts: true,
      purchaseInvoice: {
        select: {
          id: true,
          supplier: true,
          invoiceNo: true,
          invoiceDate: true,
          currency: true,
          postedAt: true,
        },
      },
    },
  });

  if (lines.length > MAX_COST_SOURCES) {
    throw new ConflictException(
      'This raw material lot has too many purchase cost sources; reconcile the lot before using it in production.',
    );
  }
  if (lines.length === 0) {
    return {
      materialCostStatus: ProductionMaterialCostStatus.NO_PURCHASE_SOURCE,
      costUnitPrice: null,
      materialCostTotal: null,
      costCurrency: null,
      costSourceCount: 0,
    };
  }

  const currencies = new Set(
    lines.map((line) => line.purchaseInvoice.currency.trim().toUpperCase()),
  );
  const costSources = lines.map((line) => {
    const lineCost = line.netAmount.plus(line.allocatedCosts);
    const sourceUnitCost = lineCost.div(String(line.quantity));
    return {
      purchaseInvoiceId: line.purchaseInvoice.id,
      purchaseInvoiceLineId: line.id,
      supplier: line.purchaseInvoice.supplier,
      invoiceNo: line.purchaseInvoice.invoiceNo,
      invoiceDate: line.purchaseInvoice.invoiceDate.toISOString(),
      postedAt: line.purchaseInvoice.postedAt?.toISOString() ?? null,
      purchasedQuantity: line.quantity,
      unit: line.unit,
      currency: line.purchaseInvoice.currency.trim().toUpperCase(),
      netAmount: line.netAmount.toFixed(2),
      allocatedCosts: line.allocatedCosts.toFixed(2),
      sourceUnitCost: sourceUnitCost.toString(),
    };
  });

  if (currencies.size !== 1) {
    return {
      materialCostStatus: ProductionMaterialCostStatus.MIXED_CURRENCY,
      costUnitPrice: null,
      materialCostTotal: null,
      costCurrency: null,
      costSourceCount: lines.length,
      costSources,
    };
  }

  const purchaseQuantity = lines.reduce(
    (total, line) => total.plus(String(line.quantity)),
    new Prisma.Decimal(0),
  );
  const purchaseCost = lines.reduce(
    (total, line) => total.plus(line.netAmount).plus(line.allocatedCosts),
    new Prisma.Decimal(0),
  );
  if (purchaseQuantity.isZero()) {
    throw new ConflictException(
      'Purchase cost sources have no usable quantity; reconcile the lot before production.',
    );
  }

  const exactUnitCost = purchaseCost.div(purchaseQuantity);
  const costUnitPrice = exactUnitCost.toDecimalPlaces(8, 4);
  const materialCostTotal = roundCurrency(
    exactUnitCost.mul(String(input.quantityUsed)),
  );
  if (
    costUnitPrice.greaterThan(MAX_STORED_UNIT_COST) ||
    materialCostTotal.greaterThan(MAX_STORED_AMOUNT)
  ) {
    throw new BadRequestException(
      'The material cost exceeds the supported amount range.',
    );
  }

  return {
    materialCostStatus: ProductionMaterialCostStatus.COSTED,
    costUnitPrice,
    materialCostTotal,
    costCurrency: [...currencies][0] ?? null,
    costSourceCount: lines.length,
    costSources,
  };
}

@Injectable()
export class ProductionBatchCostService {
  constructor(private readonly prisma: PrismaService) {}

  async findCost(productionBatchId: string, factoryId = DEFAULT_FACTORY_ID) {
    const batch = await this.prisma.productionBatch.findFirst({
      where: { id: productionBatchId, factoryId },
      select: {
        id: true,
        batchNo: true,
        productName: true,
        status: true,
        actualQuantity: true,
        unit: true,
        materials: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            rawMaterialId: true,
            quantityUsed: true,
            unit: true,
            materialCostStatus: true,
            costUnitPrice: true,
            materialCostTotal: true,
            costCurrency: true,
            costSourceCount: true,
            costSources: true,
            createdAt: true,
            rawMaterial: { select: { lotNo: true, name: true } },
          },
        },
        costExpenses: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          include: {
            actor: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });
    if (!batch) throw new NotFoundException('Production batch not found.');

    const totals = new Map<
      string,
      { material: Prisma.Decimal; expenses: Prisma.Decimal }
    >();
    const ensureCurrency = (currency: string) => {
      const normalized = currency.trim().toUpperCase();
      let totalsForCurrency = totals.get(normalized);
      if (!totalsForCurrency) {
        totalsForCurrency = {
          material: new Prisma.Decimal(0),
          expenses: new Prisma.Decimal(0),
        };
        totals.set(normalized, totalsForCurrency);
      }
      return totalsForCurrency;
    };

    for (const material of batch.materials) {
      if (
        material.materialCostStatus === ProductionMaterialCostStatus.COSTED &&
        material.costCurrency &&
        material.materialCostTotal
      ) {
        ensureCurrency(material.costCurrency).material = ensureCurrency(
          material.costCurrency,
        ).material.plus(material.materialCostTotal);
      }
    }
    for (const expense of batch.costExpenses) {
      const currencyTotals = ensureCurrency(expense.currency);
      currencyTotals.expenses = expense.reversesExpenseId
        ? currencyTotals.expenses.minus(expense.amount)
        : currencyTotals.expenses.plus(expense.amount);
    }

    const byCurrency = [...totals.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([currency, amounts]) => {
        const total = amounts.material.plus(amounts.expenses);
        return {
          currency,
          materialCost: amounts.material.toFixed(2),
          operatingExpenses: amounts.expenses.toFixed(2),
          totalCost: total.toFixed(2),
          unitCost:
            batch.actualQuantity && batch.actualQuantity > 0
              ? total
                  .div(String(batch.actualQuantity))
                  .toDecimalPlaces(6, 4)
                  .toFixed(6)
              : null,
          outputQuantity: batch.actualQuantity,
          outputUnit: batch.unit,
        };
      });

    const missingMaterials = batch.materials.filter(
      (material) =>
        material.materialCostStatus !== ProductionMaterialCostStatus.COSTED,
    );
    return {
      batch: {
        id: batch.id,
        batchNo: batch.batchNo,
        productName: batch.productName,
        status: batch.status,
        actualQuantity: batch.actualQuantity,
        unit: batch.unit,
      },
      status: 'ESTIMATE',
      requiresExpenseReview: true,
      materialCostComplete: missingMaterials.length === 0,
      missingMaterialCostCount: missingMaterials.length,
      currencies: byCurrency,
      materials: batch.materials.map((material) => ({
        id: material.id,
        rawMaterialId: material.rawMaterialId,
        lotNo: material.rawMaterial.lotNo,
        materialName: material.rawMaterial.name,
        quantityUsed: material.quantityUsed,
        unit: material.unit,
        costStatus: material.materialCostStatus,
        unitCost: material.costUnitPrice?.toString() ?? null,
        totalCost: material.materialCostTotal?.toFixed(2) ?? null,
        currency: material.costCurrency?.trim() ?? null,
        sourceCount: material.costSourceCount,
        sources: material.costSources,
        usedAt: material.createdAt.toISOString(),
      })),
      expenses: batch.costExpenses.map((expense) => ({
        id: expense.id,
        category: expense.category,
        sourceReference: expense.sourceReference,
        amount: expense.amount.toFixed(2),
        currency: expense.currency.trim(),
        note: expense.note,
        actor: expense.actor,
        reversesExpenseId: expense.reversesExpenseId,
        createdAt: expense.createdAt.toISOString(),
      })),
    };
  }

  async addExpense(
    productionBatchId: string,
    dto: CreateProductionBatchExpenseDto,
    actorId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const source = normalizeSourceReference(dto.sourceReference);
    const amount = new Prisma.Decimal(String(dto.amount)).toDecimalPlaces(2);
    if (
      amount.isNegative() ||
      amount.isZero() ||
      amount.greaterThan(MAX_STORED_AMOUNT)
    ) {
      throw new BadRequestException(
        'Cost amount is outside the supported range.',
      );
    }
    const currency = dto.currency.trim().toUpperCase();
    const payload = {
      productionBatchId,
      factoryId,
      category: dto.category,
      sourceKey: source.sourceKey,
      amount: amount.toFixed(2),
      currency,
      note: dto.note.trim(),
    };
    const hash = requestHash(payload);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.productionBatchExpense.findUnique({
          where: { idempotencyKey: dto.idempotencyKey },
          include: { actor: { select: { id: true, name: true, email: true } } },
        });
        if (existing) {
          if (existing.requestHash !== hash) {
            throw new ConflictException(
              'This cost submission key was already used for different data.',
            );
          }
          return existing;
        }

        const batch = await tx.productionBatch.findFirst({
          where: { id: productionBatchId, factoryId },
          select: { id: true, status: true },
        });
        if (!batch) throw new NotFoundException('Production batch not found.');
        if (batch.status !== ProductionBatchStatus.COMPLETED) {
          throw new ConflictException(
            'Costs can be added after the production batch is completed.',
          );
        }
        return tx.productionBatchExpense.create({
          data: {
            productionBatchId,
            factoryId,
            category: dto.category,
            sourceReference: source.sourceReference,
            sourceKey: source.sourceKey,
            idempotencyKey: dto.idempotencyKey.toLowerCase(),
            requestHash: hash,
            amount,
            currency,
            note: dto.note.trim(),
            actorId,
          },
          include: { actor: { select: { id: true, name: true, email: true } } },
        });
      });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        const existing = await this.prisma.productionBatchExpense.findUnique({
          where: { idempotencyKey: dto.idempotencyKey.toLowerCase() },
          include: { actor: { select: { id: true, name: true, email: true } } },
        });
        if (existing?.requestHash === hash) return existing;
        throw new ConflictException(
          'A cost entry with this source or request key already exists.',
        );
      }
      throw error;
    }
  }

  async reverseExpense(
    productionBatchId: string,
    expenseId: string,
    dto: ReverseProductionBatchExpenseDto,
    actorId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const source = normalizeSourceReference(dto.sourceReference);
    const payload = {
      productionBatchId,
      factoryId,
      expenseId,
      sourceKey: source.sourceKey,
      note: dto.note.trim(),
    };
    const hash = requestHash(payload);
    const idempotencyKey = dto.idempotencyKey.toLowerCase();

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.productionBatchExpense.findUnique({
          where: { idempotencyKey },
          include: { actor: { select: { id: true, name: true, email: true } } },
        });
        if (existing) {
          if (existing.requestHash !== hash) {
            throw new ConflictException(
              'This cost reversal key was already used for different data.',
            );
          }
          return existing;
        }

        const original = await tx.productionBatchExpense.findFirst({
          where: { id: expenseId, productionBatchId, factoryId },
          include: { reversal: { select: { id: true } } },
        });
        if (!original) throw new NotFoundException('Cost entry not found.');
        if (original.reversesExpenseId || original.reversal) {
          throw new ConflictException(
            'This cost entry has already been reversed or is itself a reversal.',
          );
        }
        return tx.productionBatchExpense.create({
          data: {
            productionBatchId,
            factoryId,
            category: original.category,
            sourceReference: source.sourceReference,
            sourceKey: source.sourceKey,
            idempotencyKey,
            requestHash: hash,
            amount: original.amount,
            currency: original.currency,
            note: dto.note.trim(),
            actorId,
            reversesExpenseId: original.id,
          },
          include: { actor: { select: { id: true, name: true, email: true } } },
        });
      });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) {
        const existing = await this.prisma.productionBatchExpense.findUnique({
          where: { idempotencyKey },
          include: { actor: { select: { id: true, name: true, email: true } } },
        });
        if (existing?.requestHash === hash) return existing;
        throw new ConflictException(
          'A cost reversal with this source or request key already exists.',
        );
      }
      throw error;
    }
  }
}

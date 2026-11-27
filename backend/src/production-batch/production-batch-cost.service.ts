import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  Prisma,
  ProductionCostCategory,
  ProductionBatchStatus,
  ProductionMaterialCostStatus,
  PurchaseInvoiceStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';
import { CreateProductionBatchExpenseDto } from './dto/create-production-batch-expense.dto.js';
import { AllocateSharedOverheadDto } from './dto/allocate-shared-overhead.dto.js';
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

function deterministicUuid(seed: string) {
  const bytes = createHash('sha256').update(seed).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function activeDurationMilliseconds(
  events: { eventType: string; occurredAt: Date }[],
) {
  let activeSince: Date | null = null;
  let duration = 0;
  for (const event of events) {
    if (event.eventType === 'START' || event.eventType === 'RESUME') {
      activeSince = event.occurredAt;
      continue;
    }
    if (
      activeSince &&
      (event.eventType === 'PAUSE' || event.eventType === 'COMPLETE')
    ) {
      duration += Math.max(
        0,
        event.occurredAt.getTime() - activeSince.getTime(),
      );
      activeSince = null;
    }
  }
  return duration;
}

export function allocateCurrencyAmount(
  amount: Prisma.Decimal,
  weights: { id: string; durationMilliseconds: number }[],
) {
  const totalDuration = weights.reduce(
    (total, item) => total + item.durationMilliseconds,
    0,
  );
  if (
    !Number.isSafeInteger(totalDuration) ||
    totalDuration <= 0 ||
    weights.some(
      (item) =>
        !Number.isSafeInteger(item.durationMilliseconds) ||
        item.durationMilliseconds <= 0,
    )
  ) {
    throw new BadRequestException(
      'A positive recorded production duration is required for every selected batch.',
    );
  }

  const totalMinorUnits = amount.mul(100);
  const rows = weights.map((item) => {
    const exactMinorUnits = totalMinorUnits
      .mul(item.durationMilliseconds)
      .div(totalDuration);
    const minorUnits = exactMinorUnits.toDecimalPlaces(
      0,
      Prisma.Decimal.ROUND_FLOOR,
    );
    return {
      ...item,
      minorUnits,
      remainder: exactMinorUnits.minus(minorUnits),
    };
  });
  const remainingMinorUnits = totalMinorUnits.minus(
    rows.reduce((sum, row) => sum.plus(row.minorUnits), new Prisma.Decimal(0)),
  );
  const remainingCount = remainingMinorUnits.toNumber();
  if (
    !Number.isSafeInteger(remainingCount) ||
    remainingCount < 0 ||
    remainingCount > rows.length
  ) {
    throw new BadRequestException('The shared cost could not be allocated.');
  }
  rows
    .slice()
    .sort(
      (left, right) =>
        right.remainder.comparedTo(left.remainder) ||
        left.id.localeCompare(right.id),
    )
    .slice(0, remainingCount)
    .forEach((row) => {
      row.minorUnits = row.minorUnits.plus(1);
    });

  if (rows.some((row) => row.minorUnits.isZero())) {
    throw new BadRequestException(
      'The shared cost must allocate at least 0.01 to each selected batch.',
    );
  }
  return rows.map(({ id, durationMilliseconds, minorUnits }) => ({
    id,
    durationMilliseconds,
    amount: minorUnits.div(100).toDecimalPlaces(2),
  }));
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

  async allocateSharedOverhead(
    dto: AllocateSharedOverheadDto,
    actorId: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const productionBatchIds = [
      ...new Set(dto.productionBatchIds.map((id) => id.toLowerCase())),
    ].sort();
    if (productionBatchIds.length !== dto.productionBatchIds.length) {
      throw new BadRequestException(
        'Selected production batches must be unique.',
      );
    }
    const source = normalizeSourceReference(dto.sourceReference);
    const amount = new Prisma.Decimal(String(dto.amount)).toDecimalPlaces(2);
    const currency = dto.currency.trim().toUpperCase();
    const idempotencyKey = dto.idempotencyKey.toLowerCase();
    if (
      !source.sourceReference ||
      !dto.note.trim() ||
      amount.isNegative() ||
      amount.isZero() ||
      amount.greaterThan(MAX_STORED_AMOUNT)
    ) {
      throw new BadRequestException(
        'A valid source, note, and supported positive cost amount are required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const batches = await tx.productionBatch.findMany({
        where: {
          id: { in: productionBatchIds },
          factoryId,
          status: ProductionBatchStatus.COMPLETED,
        },
        select: {
          id: true,
          batchNo: true,
          materials: {
            select: { materialCostStatus: true, costCurrency: true },
          },
          costExpenses: { select: { currency: true } },
          stages: {
            where: { status: 'COMPLETED' },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            select: {
              events: {
                orderBy: { ledgerSequence: 'asc' },
                select: { eventType: true, occurredAt: true },
              },
            },
          },
        },
      });
      if (batches.length !== productionBatchIds.length) {
        throw new ConflictException(
          'Every selected batch must exist in this factory and be completed.',
        );
      }

      const weightedBatches = batches
        .map((batch) => ({
          ...batch,
          durationMilliseconds: batch.stages.reduce(
            (total, stage) => total + activeDurationMilliseconds(stage.events),
            0,
          ),
        }))
        .sort((left, right) => left.id.localeCompare(right.id));
      const allocations = allocateCurrencyAmount(
        amount,
        weightedBatches.map(({ id, durationMilliseconds }) => ({
          id,
          durationMilliseconds,
        })),
      );

      const existingCurrencies = new Set<string>();
      for (const batch of weightedBatches) {
        if (
          batch.materials.some(
            (material) =>
              material.materialCostStatus ===
              ProductionMaterialCostStatus.MIXED_CURRENCY,
          )
        ) {
          throw new ConflictException(
            `Batch ${batch.batchNo} already contains mixed-currency material cost.`,
          );
        }
        for (const material of batch.materials) {
          if (
            material.materialCostStatus ===
              ProductionMaterialCostStatus.COSTED &&
            material.costCurrency
          ) {
            existingCurrencies.add(material.costCurrency.trim().toUpperCase());
          }
        }
        for (const expense of batch.costExpenses) {
          existingCurrencies.add(expense.currency.trim().toUpperCase());
        }
      }
      if ([...existingCurrencies].some((existing) => existing !== currency)) {
        throw new ConflictException(
          'Shared overhead must use the same currency as all existing costs in the selected batches.',
        );
      }

      const commonPayload = {
        factoryId,
        productionBatchIds,
        sourceReference: source.sourceReference,
        amount: amount.toFixed(2),
        currency,
        note: dto.note.trim(),
        allocations: allocations.map((allocation) => ({
          productionBatchId: allocation.id,
          durationMilliseconds: allocation.durationMilliseconds,
          amount: allocation.amount.toFixed(2),
        })),
      };
      const commonHash = requestHash(commonPayload);
      const expenseKeys = allocations.map(({ id }) =>
        deterministicUuid(`atlas-shared-overhead:${idempotencyKey}:${id}`),
      );
      const existingExpenses = await tx.productionBatchExpense.findMany({
        where: { idempotencyKey: { in: expenseKeys } },
        include: { actor: { select: { id: true, name: true, email: true } } },
      });

      if (existingExpenses.length > 0) {
        if (existingExpenses.length !== allocations.length) {
          throw new ConflictException(
            'A partial shared overhead allocation already exists; contact an administrator before retrying.',
          );
        }
        const existingByKey = new Map(
          existingExpenses.map((expense) => [expense.idempotencyKey, expense]),
        );
        const replay = allocations.map((allocation, index) => {
          const expenseKey = expenseKeys[index];
          if (!expenseKey) return null;
          const expense = existingByKey.get(expenseKey);
          const lineHash = requestHash({
            commonHash,
            productionBatchId: allocation.id,
            amount: allocation.amount.toFixed(2),
          });
          if (!expense || expense.requestHash !== lineHash) return null;
          return {
            productionBatchId: allocation.id,
            batchNo: weightedBatches.find(
              (batch) => batch.id === allocation.id,
            )!.batchNo,
            durationMinutes: Number(
              (allocation.durationMilliseconds / 60_000).toFixed(3),
            ),
            amount: allocation.amount.toFixed(2),
            expense,
          };
        });
        if (replay.some((line) => line === null)) {
          throw new ConflictException(
            'This shared overhead key was already used for different cost data.',
          );
        }
        return {
          id: idempotencyKey,
          currency,
          totalAmount: amount.toFixed(2),
          allocations: replay,
        };
      }

      const created: {
        productionBatchId: string;
        batchNo: string;
        durationMinutes: number;
        amount: string;
        expense: (typeof existingExpenses)[number];
      }[] = [];
      for (const [index, allocation] of allocations.entries()) {
        const expenseKey = expenseKeys[index];
        if (!expenseKey) {
          throw new BadRequestException('Could not create an allocation key.');
        }
        const lineHash = requestHash({
          commonHash,
          productionBatchId: allocation.id,
          amount: allocation.amount.toFixed(2),
        });
        const expense = await tx.productionBatchExpense.create({
          data: {
            productionBatchId: allocation.id,
            factoryId,
            category: ProductionCostCategory.OVERHEAD,
            sourceReference: source.sourceReference,
            sourceKey: `SHARED:${idempotencyKey}:${allocation.id}`,
            idempotencyKey: expenseKey,
            requestHash: lineHash,
            amount: allocation.amount,
            currency,
            note: dto.note.trim(),
            actorId,
          },
          include: { actor: { select: { id: true, name: true, email: true } } },
        });
        const batch = weightedBatches.find((item) => item.id === allocation.id);
        created.push({
          productionBatchId: allocation.id,
          batchNo: batch?.batchNo ?? allocation.id,
          durationMinutes: Number(
            (allocation.durationMilliseconds / 60_000).toFixed(3),
          ),
          amount: allocation.amount.toFixed(2),
          expense,
        });
      }
      return {
        id: idempotencyKey,
        currency,
        totalAmount: amount.toFixed(2),
        allocations: created,
      };
    });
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

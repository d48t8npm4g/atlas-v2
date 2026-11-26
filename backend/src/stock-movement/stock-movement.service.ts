import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';

import {
  AnalysisStatus,
  Prisma,
  StockMovementType,
} from '../generated/prisma/client.js';

import { PrismaService } from '../prisma/prisma.service.js';
import {
  normalizeLimit,
  normalizePagination,
  resolveCurrentPage,
} from '../shared/pagination.js';
import {
  addQuantities,
  quantityIsLessThan,
  quantitySumExceeds,
  subtractQuantities,
} from '../shared/quantity.js';
import {
  normalizeOptionalText,
  normalizeSearchTerm,
} from '../shared/search.js';
import { parseUtcDateOnlyBoundary } from '../shared/date-range.js';
import { isCoaExpired } from '../coa/coa-expiry.js';
import { DEFAULT_FACTORY_ID } from '../factory/factory.constants.js';

type StockBalanceSnapshot = {
  total: number;
  available: number;
  reserved: number;
};

function readBalanceSnapshot(
  value: Prisma.JsonValue | null,
): StockBalanceSnapshot | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const snapshot = value as Record<string, unknown>;
  if (
    typeof snapshot.total !== 'number' ||
    !Number.isFinite(snapshot.total) ||
    snapshot.total < 0 ||
    typeof snapshot.available !== 'number' ||
    !Number.isFinite(snapshot.available) ||
    snapshot.available < 0 ||
    typeof snapshot.reserved !== 'number' ||
    !Number.isFinite(snapshot.reserved) ||
    snapshot.reserved < 0 ||
    snapshot.available + snapshot.reserved > snapshot.total
  ) {
    return null;
  }
  return {
    total: snapshot.total,
    available: snapshot.available,
    reserved: snapshot.reserved,
  };
}

function balanceMatches(
  actual: StockBalanceSnapshot,
  expected: StockBalanceSnapshot,
): boolean {
  return (
    actual.total === expected.total &&
    actual.available === expected.available &&
    actual.reserved === expected.reserved
  );
}

function serializeLedgerSequence<T extends object>(movement: T) {
  const ledgerSequence = (movement as { ledgerSequence?: unknown })
    .ledgerSequence;
  if (typeof ledgerSequence !== 'bigint') return movement;
  return { ...movement, ledgerSequence: ledgerSequence.toString() };
}

@Injectable()
export class StockMovementService {
  constructor(private readonly prisma: PrismaService) {}

  async findRecent(limit: unknown = 10, factoryId = DEFAULT_FACTORY_ID) {
    const safeLimit = normalizeLimit(limit, 10);

    const movements = await this.prisma.stockMovement.findMany({
      where: { rawMaterial: { archivedAt: null, factoryId } },
      orderBy: { ledgerSequence: 'desc' },
      take: safeLimit,
      include: {
        rawMaterial: {
          select: { id: true, lotNo: true, name: true },
        },
      },
    });
    return movements.map(serializeLedgerSequence);
  }

  async findByRawMaterial(
    rawMaterialId: string,
    page: unknown = 1,
    limit: unknown = 25,
    searchText?: string,
    typeText?: string,
    fromDateText?: string,
    toDateText?: string,
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const { requestedPage, pageSize } = normalizePagination(page, limit);
    const validTypes: StockMovementType[] = [
      'IN',
      'OUT',
      'ADJUSTMENT',
      'RESERVATION',
      'RELEASE',
      'REVERSAL',
    ];
    const normalizedType = normalizeOptionalText(
      typeText,
      'Stock movement type',
    )?.toUpperCase();
    if (
      normalizedType &&
      !validTypes.includes(normalizedType as StockMovementType)
    ) {
      throw new BadRequestException('Invalid stock movement type.');
    }

    const search = normalizeSearchTerm(searchText);
    const dateMessages = {
      format: 'Dates must use YYYY-MM-DD format.',
      invalid: 'Invalid stock movement date.',
    };
    const fromDate = parseUtcDateOnlyBoundary(
      fromDateText,
      false,
      dateMessages,
    );
    const toDateExclusive = parseUtcDateOnlyBoundary(
      toDateText,
      true,
      dateMessages,
    );
    if (fromDate && toDateExclusive && fromDate >= toDateExclusive) {
      throw new BadRequestException(
        'Start date must be on or before end date.',
      );
    }
    const parsedQuantity = search ? Number(search) : Number.NaN;
    const where: Prisma.StockMovementWhereInput = {
      rawMaterialId,
      ...(fromDate || toDateExclusive
        ? {
            movementDate: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDateExclusive ? { lt: toDateExclusive } : {}),
            },
          }
        : {}),
      ...(normalizedType ? { type: normalizedType as StockMovementType } : {}),
      ...(search
        ? {
            OR: [
              { referenceNo: { contains: search, mode: 'insensitive' } },
              { reason: { contains: search, mode: 'insensitive' } },
              { notes: { contains: search, mode: 'insensitive' } },
              { unit: { contains: search, mode: 'insensitive' } },
              ...(validTypes.includes(search.toUpperCase() as StockMovementType)
                ? [{ type: search.toUpperCase() as StockMovementType }]
                : []),
              ...(Number.isFinite(parsedQuantity)
                ? [{ quantity: parsedQuantity }]
                : []),
            ],
          }
        : {}),
    };
    const snapshot = await this.prisma.$transaction(
      async (transaction) => {
        const rawMaterial = await transaction.rawMaterial.findUnique({
          where: { id: rawMaterialId, factoryId },
          select: { id: true },
        });
        if (!rawMaterial) {
          throw new NotFoundException('Raw material not found.');
        }

        const [total, groupedCounts, latestMovement] = await Promise.all([
          transaction.stockMovement.count({ where }),
          transaction.stockMovement.groupBy({
            by: ['type'],
            where: { rawMaterialId },
            _count: { _all: true },
          }),
          transaction.stockMovement.findFirst({
            where: { rawMaterialId },
            orderBy: { ledgerSequence: 'desc' },
            select: { id: true },
          }),
        ]);
        const totalPages = Math.ceil(total / pageSize);
        const currentPage = resolveCurrentPage(requestedPage, total, pageSize);
        const rows = await transaction.stockMovement.findMany({
          where,
          orderBy: { ledgerSequence: 'desc' },
          skip: (currentPage - 1) * pageSize,
          take: pageSize,
          include: {
            reversal: { select: { id: true, createdAt: true, reason: true } },
          },
        });
        const data = rows.map((movement) => ({
          ...movement,
          canReverse:
            movement.id === latestMovement?.id &&
            movement.type !== 'REVERSAL' &&
            movement.reversesMovementId === null &&
            movement.balanceBefore !== null &&
            movement.balanceAfter !== null &&
            movement.reversal === null,
        }));

        return {
          currentPage,
          data: data.map(serializeLedgerSequence),
          groupedCounts,
          total,
          totalPages,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const countsByType: Record<StockMovementType, number> = {
      IN: 0,
      OUT: 0,
      ADJUSTMENT: 0,
      RESERVATION: 0,
      RELEASE: 0,
      REVERSAL: 0,
    };
    for (const group of snapshot.groupedCounts) {
      countsByType[group.type] = group._count._all;
    }

    return {
      data: snapshot.data,
      countsByType,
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

  async create(
    rawMaterialId: string,
    data: {
      idempotencyKey: string;
      type: StockMovementType;
      quantity: number;
      unit: string;
      referenceNo?: string;
      reason?: string;
      notes?: string;
      movementDate?: Date;
    },
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    if (data.type === 'REVERSAL') {
      throw new BadRequestException(
        'Use the reversal action to reverse an existing movement.',
      );
    }
    if (
      !Number.isFinite(data.quantity) ||
      data.quantity < 0 ||
      (data.type !== 'ADJUSTMENT' && data.quantity === 0)
    ) {
      throw new BadRequestException(
        data.type === 'ADJUSTMENT'
          ? 'Adjustment target cannot be negative.'
          : 'Quantity must be greater than zero.',
      );
    }

    const unit = data.unit.trim();
    const reason = data.reason?.trim();
    if (!unit) {
      throw new BadRequestException('Choose a unit.');
    }
    if (!reason) {
      throw new BadRequestException('Provide a reason for the stock movement.');
    }

    const idempotencyKey = data.idempotencyKey.toLowerCase();
    const normalizedRequest = {
      rawMaterialId,
      type: data.type,
      quantity: data.quantity,
      unit,
      referenceNo: data.referenceNo?.trim() || null,
      reason,
      notes: data.notes?.trim() || null,
      movementDate: data.movementDate?.toISOString() ?? null,
    };
    const requestHash = createHash('sha256')
      .update(JSON.stringify(normalizedRequest))
      .digest('hex');

    try {
      const movement = await this.prisma.$transaction(async (tx) => {
        const previous = await tx.stockMovement.findUnique({
          where: { idempotencyKey },
        });
        if (previous) {
          return this.resolveIdempotentReplay(previous, requestHash);
        }

        await this.lockRawMaterial(tx, rawMaterialId, factoryId);
        const rawMaterial = await tx.rawMaterial.findFirst({
          where: {
            id: rawMaterialId,
            factoryId,
            archivedAt: null,
          },
        });

        if (!rawMaterial) {
          throw new NotFoundException('Raw material not found.');
        }

        if (unit !== rawMaterial.unit) {
          throw new BadRequestException(
            `Unit mismatch. Raw material unit is ${rawMaterial.unit}, but ${unit} was provided.`,
          );
        }

        let newRemaining = rawMaterial.remaining;
        let newReserved = rawMaterial.reserved;

        if (data.type === 'IN') {
          newRemaining = addQuantities(newRemaining, data.quantity);
        }

        if (data.type === 'OUT') {
          await this.ensureCoaCurrent(
            tx,
            rawMaterialId,
            rawMaterial.lotNo,
            rawMaterial.analysisStatus,
          );

          if (quantityIsLessThan(rawMaterial.remaining, data.quantity)) {
            throw new BadRequestException(
              `Insufficient stock. Available: ${rawMaterial.remaining} ${rawMaterial.unit}.`,
            );
          }

          newRemaining = subtractQuantities(newRemaining, data.quantity);
        }

        if (data.type === 'ADJUSTMENT') {
          if (
            quantitySumExceeds(
              data.quantity,
              rawMaterial.reserved,
              rawMaterial.quantity,
            )
          ) {
            throw new BadRequestException(
              'Adjusted available stock plus reservations cannot exceed the total quantity.',
            );
          }

          newRemaining = data.quantity;
        }

        if (data.type === 'RESERVATION') {
          await this.ensureCoaCurrent(
            tx,
            rawMaterialId,
            rawMaterial.lotNo,
            rawMaterial.analysisStatus,
          );

          if (quantityIsLessThan(rawMaterial.remaining, data.quantity)) {
            throw new BadRequestException(
              `Insufficient stock for reservation. Available: ${rawMaterial.remaining} ${rawMaterial.unit}.`,
            );
          }

          newRemaining = subtractQuantities(newRemaining, data.quantity);
          newReserved = addQuantities(newReserved, data.quantity);
        }

        if (data.type === 'RELEASE') {
          if (quantityIsLessThan(rawMaterial.reserved, data.quantity)) {
            throw new BadRequestException(
              `Cannot release more than reserved stock. Reserved: ${rawMaterial.reserved} ${rawMaterial.unit}.`,
            );
          }

          newRemaining = addQuantities(newRemaining, data.quantity);
          newReserved = subtractQuantities(newReserved, data.quantity);
        }

        if (newRemaining < 0) {
          throw new BadRequestException('Insufficient stock.');
        }

        const newQuantity =
          data.type === 'IN'
            ? addQuantities(rawMaterial.quantity, data.quantity)
            : rawMaterial.quantity;
        if (![newQuantity, newRemaining, newReserved].every(Number.isFinite)) {
          throw new BadRequestException(
            'This movement would exceed the supported stock quantity range.',
          );
        }
        const balanceNote =
          `Stock balance: total ${rawMaterial.quantity} ${unit}, available ${rawMaterial.remaining} ${unit}, reserved ${rawMaterial.reserved} ${unit} -> ` +
          `total ${newQuantity} ${unit}, available ${newRemaining} ${unit}, reserved ${newReserved} ${unit}.`;
        const notes = [data.notes?.trim(), balanceNote]
          .filter(Boolean)
          .join('\n');
        const balanceBefore: StockBalanceSnapshot = {
          total: rawMaterial.quantity,
          available: rawMaterial.remaining,
          reserved: rawMaterial.reserved,
        };
        const balanceAfter: StockBalanceSnapshot = {
          total: newQuantity,
          available: newRemaining,
          reserved: newReserved,
        };

        const movement = await tx.stockMovement.create({
          data: {
            idempotencyKey,
            requestHash,
            rawMaterialId,
            type: data.type,
            quantity: data.quantity,
            unit,
            referenceNo: data.referenceNo?.trim() || undefined,
            reason,
            notes,
            balanceBefore,
            balanceAfter,
            movementDate: data.movementDate ?? new Date(),
          },
        });

        if (data.type === 'OUT') {
          const stockUpdate = await tx.rawMaterial.updateMany({
            where: {
              id: rawMaterialId,
              factoryId,
              archivedAt: null,
              unit,
              quantity: rawMaterial.quantity,
              remaining: rawMaterial.remaining,
              reserved: rawMaterial.reserved,
            },
            data: {
              remaining: newRemaining,
            },
          });

          if (stockUpdate.count !== 1) {
            throw new ConflictException(
              'Stock changed while recording this movement. Refresh and retry.',
            );
          }
        } else if (data.type === 'IN') {
          const stockUpdate = await tx.rawMaterial.updateMany({
            where: {
              id: rawMaterialId,
              factoryId,
              archivedAt: null,
              unit,
              quantity: rawMaterial.quantity,
              remaining: rawMaterial.remaining,
              reserved: rawMaterial.reserved,
            },
            data: {
              quantity: newQuantity,
              remaining: newRemaining,
            },
          });

          if (stockUpdate.count !== 1) {
            throw new ConflictException(
              'Stock changed while recording this movement. Refresh and retry.',
            );
          }
        } else if (data.type === 'ADJUSTMENT') {
          const stockUpdate = await tx.rawMaterial.updateMany({
            where: {
              id: rawMaterialId,
              factoryId,
              archivedAt: null,
              unit,
              remaining: rawMaterial.remaining,
              reserved: rawMaterial.reserved,
            },
            data: {
              remaining: newRemaining,
            },
          });

          if (stockUpdate.count !== 1) {
            throw new ConflictException(
              'Stock changed while recording this adjustment. Refresh and retry.',
            );
          }
        } else if (data.type === 'RESERVATION' || data.type === 'RELEASE') {
          const stockUpdate = await tx.rawMaterial.updateMany({
            where: {
              id: rawMaterialId,
              factoryId,
              archivedAt: null,
              unit,
              remaining: rawMaterial.remaining,
              reserved: rawMaterial.reserved,
            },
            data: {
              remaining: newRemaining,
              reserved: newReserved,
            },
          });

          if (stockUpdate.count !== 1) {
            throw new ConflictException(
              'Stock changed while recording this reservation. Refresh and retry.',
            );
          }
        }

        return movement;
      });
      return serializeLedgerSequence(movement);
    } catch (error) {
      if (!this.isUniqueConstraintViolation(error)) throw error;
      const previous = await this.prisma.stockMovement.findUnique({
        where: { idempotencyKey },
      });
      if (!previous) throw error;
      return serializeLedgerSequence(
        this.resolveIdempotentReplay(previous, requestHash),
      );
    }
  }

  async reverse(
    rawMaterialId: string,
    movementId: string,
    data: { idempotencyKey: string; reason: string },
    factoryId = DEFAULT_FACTORY_ID,
  ) {
    const reason = data.reason.trim();
    if (reason.length < 3 || reason.length > 500) {
      throw new BadRequestException(
        'Provide a reversal reason between 3 and 500 characters.',
      );
    }

    const idempotencyKey = data.idempotencyKey.toLowerCase();
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          operation: 'reverse-stock-movement',
          rawMaterialId,
          movementId,
          reason,
        }),
      )
      .digest('hex');

    try {
      const movement = await this.prisma.$transaction(async (tx) => {
        const previous = await tx.stockMovement.findUnique({
          where: { idempotencyKey },
        });
        if (previous)
          return this.resolveIdempotentReplay(previous, requestHash);

        await this.lockRawMaterial(tx, rawMaterialId, factoryId);
        const rawMaterial = await tx.rawMaterial.findFirst({
          where: { id: rawMaterialId, factoryId, archivedAt: null },
          select: {
            id: true,
            quantity: true,
            remaining: true,
            reserved: true,
            unit: true,
          },
        });
        if (!rawMaterial)
          throw new NotFoundException('Raw material not found.');

        const original = await tx.stockMovement.findFirst({
          where: {
            id: movementId,
            rawMaterialId,
            rawMaterial: { factoryId },
          },
          select: {
            id: true,
            type: true,
            quantity: true,
            unit: true,
            referenceNo: true,
            reversesMovementId: true,
            balanceBefore: true,
            balanceAfter: true,
          },
        });
        if (!original) throw new NotFoundException('Stock movement not found.');
        if (original.type === 'REVERSAL' || original.reversesMovementId) {
          throw new BadRequestException(
            'A reversal cannot itself be reversed.',
          );
        }

        const existingReversal = await tx.stockMovement.findUnique({
          where: { reversesMovementId: original.id },
          select: { id: true },
        });
        if (existingReversal) {
          throw new ConflictException(
            'This stock movement has already been reversed.',
          );
        }

        const latestMovement = await tx.stockMovement.findFirst({
          where: { rawMaterialId },
          orderBy: { ledgerSequence: 'desc' },
          select: { id: true },
        });
        if (latestMovement?.id !== original.id) {
          throw new ConflictException(
            'Reverse later stock movements first so the balance can be restored safely.',
          );
        }

        const balanceBefore = readBalanceSnapshot(original.balanceBefore);
        const balanceAfter = readBalanceSnapshot(original.balanceAfter);
        if (!balanceBefore || !balanceAfter) {
          throw new BadRequestException(
            'This older movement has no saved balance snapshot and cannot be reversed automatically. Record a reviewed stock correction instead.',
          );
        }

        const currentBalance: StockBalanceSnapshot = {
          total: rawMaterial.quantity,
          available: rawMaterial.remaining,
          reserved: rawMaterial.reserved,
        };
        if (!balanceMatches(currentBalance, balanceAfter)) {
          throw new ConflictException(
            'The current stock balance no longer matches this movement. Refresh and reverse newer movements first.',
          );
        }
        if (rawMaterial.unit !== original.unit) {
          throw new ConflictException(
            'The raw material unit changed after this movement; the balance must be reconciled manually.',
          );
        }

        const stockUpdate = await tx.rawMaterial.updateMany({
          where: {
            id: rawMaterialId,
            factoryId,
            archivedAt: null,
            unit: rawMaterial.unit,
            quantity: rawMaterial.quantity,
            remaining: rawMaterial.remaining,
            reserved: rawMaterial.reserved,
          },
          data: {
            quantity: balanceBefore.total,
            remaining: balanceBefore.available,
            reserved: balanceBefore.reserved,
          },
        });
        if (stockUpdate.count !== 1) {
          throw new ConflictException(
            'Stock changed while reversing this movement. Refresh and retry.',
          );
        }

        const balanceNote =
          `Reversal of ${original.id}. Balance restored: total ${rawMaterial.quantity} ${rawMaterial.unit}, available ${rawMaterial.remaining} ${rawMaterial.unit}, reserved ${rawMaterial.reserved} ${rawMaterial.unit} -> ` +
          `total ${balanceBefore.total} ${rawMaterial.unit}, available ${balanceBefore.available} ${rawMaterial.unit}, reserved ${balanceBefore.reserved} ${rawMaterial.unit}.`;
        return tx.stockMovement.create({
          data: {
            idempotencyKey,
            requestHash,
            rawMaterialId,
            type: 'REVERSAL',
            quantity: original.quantity,
            unit: original.unit,
            referenceNo: original.referenceNo ?? undefined,
            reason,
            notes: balanceNote,
            balanceBefore: balanceAfter,
            balanceAfter: balanceBefore,
            reversesMovementId: original.id,
          },
        });
      });
      return serializeLedgerSequence(movement);
    } catch (error) {
      if (!this.isUniqueConstraintViolation(error)) throw error;
      const previous = await this.prisma.stockMovement.findUnique({
        where: { idempotencyKey },
      });
      if (previous) {
        return serializeLedgerSequence(
          this.resolveIdempotentReplay(previous, requestHash),
        );
      }
      const existingReversal = await this.prisma.stockMovement.findUnique({
        where: { reversesMovementId: movementId },
        select: { id: true },
      });
      if (existingReversal) {
        throw new ConflictException(
          'This stock movement has already been reversed.',
        );
      }
      throw error;
    }
  }

  private resolveIdempotentReplay<T extends { requestHash: string | null }>(
    previous: T,
    requestHash: string,
  ): T {
    if (previous.requestHash !== requestHash) {
      throw new ConflictException(
        'This idempotency key was already used for a different stock movement.',
      );
    }
    return previous;
  }

  private isUniqueConstraintViolation(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    );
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

  private async ensureCoaCurrent(
    tx: Prisma.TransactionClient,
    rawMaterialId: string,
    lotNo: string,
    analysisStatus: AnalysisStatus,
  ) {
    const latestCoa = await tx.coaDocument.findFirst({
      where: { rawMaterialId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { status: true, expiryDate: true },
    });

    if (!latestCoa) {
      throw new BadRequestException(
        `Raw material ${lotNo} cannot be used because it has no COA document.`,
      );
    }

    if (latestCoa.status !== 'APPROVED') {
      throw new BadRequestException(
        `Raw material ${lotNo} cannot be used because its latest COA is not approved.`,
      );
    }

    if (analysisStatus !== 'COMPLETED') {
      throw new BadRequestException(
        `Raw material ${lotNo} cannot be used because its analysis is not complete.`,
      );
    }

    if (isCoaExpired(latestCoa.expiryDate)) {
      throw new BadRequestException(
        `Raw material ${lotNo} cannot be used because its COA has expired.`,
      );
    }
  }
}

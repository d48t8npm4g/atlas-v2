import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CoaStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateRawMaterialDto } from './dto/create-raw-material.dto.js';
import { RawMaterialService } from './raw-material.service.js';

describe('RawMaterialService stock integrity', () => {
  const rawMaterialId = 'raw-material-1';
  const existingRawMaterial = {
    id: rawMaterialId,
    lotNo: 'LOT-001',
    name: 'Resin',
    supplier: 'Supplier A',
    warehouse: 'A1',
    quantity: 50,
    remaining: 30,
    reserved: 10,
    unit: 'kg',
    archivedAt: null,
    analysisStatus: 'COMPLETED',
    coaDocuments: [{ status: CoaStatus.APPROVED, expiryDate: null }],
  };
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    rawMaterial: {
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      updateMany: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    stockMovement: {
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    productionBatchMaterial: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
  };
  const prisma = {
    $transaction:
      jest.fn<
        (
          callback: (client: typeof transaction) => Promise<unknown>,
        ) => Promise<unknown>
      >(),
    rawMaterial: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
  };
  let service: RawMaterialService;

  function createDto(
    quantity: number,
    remaining: number,
  ): CreateRawMaterialDto {
    return {
      lotNo: 'LOT-NEW',
      name: 'New resin',
      supplier: 'Supplier A',
      warehouse: 'A1',
      quantity,
      remaining,
      unit: 'kg',
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();
    transaction.$queryRaw.mockResolvedValue([{ id: rawMaterialId }]);
    transaction.rawMaterial.create.mockResolvedValue({ id: rawMaterialId });
    transaction.rawMaterial.findFirst.mockResolvedValue(existingRawMaterial);
    transaction.rawMaterial.findUnique.mockResolvedValue(existingRawMaterial);
    transaction.rawMaterial.updateMany.mockResolvedValue({ count: 1 });
    transaction.stockMovement.create.mockResolvedValue({ id: 'movement-1' });
    transaction.stockMovement.findFirst.mockResolvedValue(null);
    transaction.productionBatchMaterial.findFirst.mockResolvedValue(null);
    prisma.rawMaterial.findFirst.mockResolvedValue(existingRawMaterial);
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    );
    service = new RawMaterialService(prisma as unknown as PrismaService);
  });

  it.each([
    [10, 10, 'IN', 10],
    [50, 30, 'ADJUSTMENT', 30],
  ] as const)(
    'records the correct opening movement for total %s and available %s',
    async (quantity, remaining, movementType, movementQuantity) => {
      await service.create(createDto(quantity, remaining));

      expect(transaction.rawMaterial.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          quantity,
          remaining,
          coaStatus: CoaStatus.PENDING,
        }),
      });
      expect(transaction.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: movementType,
          quantity: movementQuantity,
          unit: 'kg',
          referenceNo: 'LOT-NEW',
          reason: 'Opening stock balance',
        }),
      });
    },
  );

  it('does not create an opening movement for an empty lot', async () => {
    await service.create(createDto(0, 0));

    expect(transaction.rawMaterial.create).toHaveBeenCalledTimes(1);
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it.each([
    [-1, 0],
    [10, 11],
    [Number.NaN, 0],
    [10, Number.POSITIVE_INFINITY],
  ])(
    'rejects invalid opening stock levels (%s total, %s available)',
    async (quantity, remaining) => {
      await expect(
        service.create(createDto(quantity, remaining)),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('requires an adjustment reason when inventory is changed', async () => {
    await expect(
      service.update(rawMaterialId, { remaining: 35 }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('includes reserved stock when validating inventory updates', async () => {
    await expect(
      service.update(rawMaterialId, {
        remaining: 41,
        adjustmentReason: 'Cycle count',
      }),
    ).rejects.toThrow(
      'Available and reserved stock cannot exceed the total quantity.',
    );

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('accepts exact decimal stock balance boundaries', async () => {
    const exactBalance = {
      ...existingRawMaterial,
      quantity: 0.3,
      remaining: 0.1,
      reserved: 0.2,
    };
    prisma.rawMaterial.findFirst.mockResolvedValueOnce(exactBalance);
    transaction.rawMaterial.findFirst.mockResolvedValueOnce(exactBalance);

    await service.update(rawMaterialId, { name: 'Updated resin' });

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        quantity: 0.3,
        remaining: 0.1,
        reserved: 0.2,
        unit: 'kg',
      },
      data: { name: 'Updated resin', unit: 'kg' },
    });
  });

  it('records a reasoned stock adjustment and compare-and-set update', async () => {
    transaction.rawMaterial.findUnique.mockResolvedValueOnce({
      ...existingRawMaterial,
      quantity: 60,
      remaining: 40,
    });

    await service.update(rawMaterialId, {
      quantity: 60,
      remaining: 40,
      adjustmentReason: '  Cycle count  ',
    });

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        quantity: 50,
        remaining: 30,
        reserved: 10,
        unit: 'kg',
      },
      data: { quantity: 60, remaining: 40, unit: 'kg' },
    });
    expect(transaction.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        rawMaterialId,
        type: 'ADJUSTMENT',
        quantity: 40,
        unit: 'kg',
        reason: 'Cycle count',
        referenceNo: 'LOT-001',
      }),
    });
  });

  it('prevents changing units after movement history exists', async () => {
    transaction.stockMovement.findFirst.mockResolvedValueOnce({
      id: 'old-movement',
    });

    await expect(
      service.update(rawMaterialId, {
        unit: 'lb',
        adjustmentReason: 'Unit correction',
      }),
    ).rejects.toThrow(
      'The unit cannot be changed after stock movement history exists.',
    );

    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('rejects an update when stock changed after the initial read', async () => {
    transaction.rawMaterial.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      service.update(rawMaterialId, {
        remaining: 35,
        adjustmentReason: 'Cycle count',
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('requires zero available and reserved stock before archiving', async () => {
    transaction.rawMaterial.findFirst.mockResolvedValueOnce({
      ...existingRawMaterial,
      remaining: 1,
      reserved: 0,
    });

    await expect(service.remove(rawMaterialId)).rejects.toThrow(
      'Available and reserved stock must be zero before archiving this raw material.',
    );

    expect(
      transaction.productionBatchMaterial.findFirst,
    ).not.toHaveBeenCalled();
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
  });

  it('prevents archiving a lot used by active production', async () => {
    transaction.rawMaterial.findFirst.mockResolvedValueOnce({
      ...existingRawMaterial,
      quantity: 0,
      remaining: 0,
      reserved: 0,
    });
    transaction.productionBatchMaterial.findFirst.mockResolvedValueOnce({
      id: 'active-usage',
    });

    await expect(service.remove(rawMaterialId)).rejects.toThrow(
      'Remove this raw material from active production batches before archiving it.',
    );

    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
  });

  it('archives an empty lot with a compare-and-set update and no stock movement', async () => {
    transaction.rawMaterial.findFirst.mockResolvedValueOnce({
      ...existingRawMaterial,
      quantity: 0,
      remaining: 0,
      reserved: 0,
    });

    await expect(service.remove(rawMaterialId)).resolves.toMatchObject({
      success: true,
      message: 'Raw material archived successfully.',
    });

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        quantity: 0,
        remaining: 0,
        reserved: 0,
      },
      data: { archivedAt: expect.any(Date) },
    });
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('returns not found when a raw material cannot be locked', async () => {
    transaction.$queryRaw.mockResolvedValueOnce([]);

    await expect(service.remove(rawMaterialId)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(transaction.rawMaterial.findFirst).not.toHaveBeenCalled();
  });
});

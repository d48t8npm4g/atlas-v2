import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CoaStatus, StockMovementType } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StockMovementService } from './stock-movement.service.js';

describe('StockMovementService.create', () => {
  const rawMaterialId = 'raw-material-1';
  const rawMaterial = {
    id: rawMaterialId,
    lotNo: 'LOT-001',
    quantity: 100,
    remaining: 50,
    reserved: 20,
    unit: 'kg',
    archivedAt: null,
    analysisStatus: 'COMPLETED',
  };
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    rawMaterial: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      updateMany: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    coaDocument: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    stockMovement: {
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
  };
  const prisma = {
    stockMovement: {
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    $transaction:
      jest.fn<
        (
          callback: (client: typeof transaction) => Promise<unknown>,
        ) => Promise<unknown>
      >(),
  };
  let service: StockMovementService;

  function createMovement(type: StockMovementType, quantity: number) {
    return service.create(rawMaterialId, {
      idempotencyKey: '00000000-0000-4000-8000-000000000001',
      type,
      quantity,
      unit: 'kg',
      reason: '  Cycle count  ',
      referenceNo: '  REF-001  ',
      notes: '  Operator note  ',
    });
  }

  function requestHash(type: StockMovementType, quantity: number) {
    return createHash('sha256')
      .update(
        JSON.stringify({
          rawMaterialId,
          type,
          quantity,
          unit: 'kg',
          referenceNo: 'REF-001',
          reason: 'Cycle count',
          notes: 'Operator note',
          movementDate: null,
        }),
      )
      .digest('hex');
  }

  beforeEach(() => {
    jest.resetAllMocks();
    transaction.$queryRaw.mockResolvedValue([{ id: rawMaterialId }]);
    transaction.rawMaterial.findFirst.mockResolvedValue(rawMaterial);
    transaction.rawMaterial.updateMany.mockResolvedValue({ count: 1 });
    transaction.coaDocument.findFirst.mockResolvedValue({
      status: CoaStatus.APPROVED,
      expiryDate: null,
    });
    transaction.stockMovement.create.mockResolvedValue({ id: 'movement-1' });
    transaction.stockMovement.findUnique.mockResolvedValue(null);
    prisma.stockMovement.findUnique.mockResolvedValue(null);
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    );
    service = new StockMovementService(prisma as unknown as PrismaService);
  });

  it.each([
    [StockMovementType.IN, 10],
    [StockMovementType.OUT, 10],
    [StockMovementType.RESERVATION, 10],
    [StockMovementType.RELEASE, 10],
  ] as const)(
    'trims audit text and records an immutable balance note for %s',
    async (type, quantity) => {
      await createMovement(type, quantity);

      expect(transaction.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          rawMaterialId,
          type,
          quantity,
          unit: 'kg',
          referenceNo: 'REF-001',
          reason: 'Cycle count',
          notes: expect.stringContaining(
            'Stock balance: total 100 kg, available 50 kg, reserved 20 kg ->',
          ),
        }),
      });
    },
  );

  it('updates total and available stock for an incoming movement', async () => {
    await createMovement(StockMovementType.IN, 10);

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        quantity: 100,
        remaining: 50,
        reserved: 20,
      },
      data: { quantity: 110, remaining: 60 },
    });
    expect(transaction.coaDocument.findFirst).not.toHaveBeenCalled();
  });

  it('returns the existing movement for the same idempotency key and request', async () => {
    const previous = {
      id: 'movement-existing',
      requestHash: requestHash(StockMovementType.IN, 10),
    };
    transaction.stockMovement.findUnique.mockResolvedValueOnce(previous);

    await expect(createMovement(StockMovementType.IN, 10)).resolves.toBe(
      previous,
    );

    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('rejects reusing an idempotency key with a different request', async () => {
    transaction.stockMovement.findUnique.mockResolvedValueOnce({
      id: 'movement-existing',
      requestHash: 'f'.repeat(64),
    });

    await expect(
      createMovement(StockMovementType.IN, 10),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('resolves a concurrent idempotency insert after the unique constraint wins', async () => {
    const previous = {
      id: 'movement-existing',
      requestHash: requestHash(StockMovementType.IN, 10),
    };
    prisma.$transaction.mockRejectedValueOnce(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );
    prisma.stockMovement.findUnique.mockResolvedValueOnce(previous);

    await expect(createMovement(StockMovementType.IN, 10)).resolves.toBe(
      previous,
    );
  });

  it('keeps fractional balances exact when adding stock', async () => {
    transaction.rawMaterial.findFirst.mockResolvedValue({
      ...rawMaterial,
      quantity: 0.1,
      remaining: 0.1,
      reserved: 0,
    });

    await createMovement(StockMovementType.IN, 0.2);

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        quantity: 0.1,
        remaining: 0.1,
        reserved: 0,
      },
      data: { quantity: 0.3, remaining: 0.3 },
    });
    expect(transaction.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        notes: expect.stringContaining(
          '-> total 0.3 kg, available 0.3 kg, reserved 0 kg.',
        ),
      }),
    });
  });

  it('decrements only available stock for an approved outgoing movement', async () => {
    await createMovement(StockMovementType.OUT, 5);

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        quantity: 100,
        remaining: 50,
        reserved: 20,
      },
      data: { remaining: 45 },
    });
    expect(transaction.coaDocument.findFirst).toHaveBeenCalledTimes(1);
  });

  it('moves available stock into reserved stock without changing total quantity', async () => {
    await createMovement(StockMovementType.RESERVATION, 10);

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        remaining: 50,
        reserved: 20,
      },
      data: { remaining: 40, reserved: 30 },
    });
  });

  it('keeps fractional reservation balances within total stock', async () => {
    transaction.rawMaterial.findFirst.mockResolvedValue({
      ...rawMaterial,
      quantity: 0.3,
      remaining: 0.3,
      reserved: 0,
    });

    await createMovement(StockMovementType.RESERVATION, 0.2);

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        remaining: 0.3,
        reserved: 0,
      },
      data: { remaining: 0.1, reserved: 0.2 },
    });
  });

  it('moves reserved stock back to available stock without changing total', async () => {
    await createMovement(StockMovementType.RELEASE, 10);

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        remaining: 50,
        reserved: 20,
      },
      data: { remaining: 60, reserved: 10 },
    });
  });

  it('uses ADJUSTMENT quantity as the target available balance, including zero', async () => {
    await createMovement(StockMovementType.ADJUSTMENT, 0);

    expect(transaction.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'ADJUSTMENT', quantity: 0 }),
    });
    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        remaining: 50,
        reserved: 20,
      },
      data: { remaining: 0 },
    });
  });

  it('rejects an adjustment that would exceed stock after reservations', async () => {
    await expect(
      createMovement(StockMovementType.ADJUSTMENT, 81),
    ).rejects.toThrow(
      'Adjusted available stock plus reservations cannot exceed the total quantity.',
    );

    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    [StockMovementType.OUT, 51],
    [StockMovementType.RESERVATION, 51],
  ] as const)(
    'rejects %s when available stock is insufficient',
    async (type, quantity) => {
      await expect(createMovement(type, quantity)).rejects.toThrow(
        'Insufficient stock',
      );

      expect(transaction.stockMovement.create).not.toHaveBeenCalled();
      expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    },
  );

  it('rejects releasing more than the reserved balance', async () => {
    await expect(createMovement(StockMovementType.RELEASE, 21)).rejects.toThrow(
      'Cannot release more than reserved stock.',
    );

    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['missing COA', null, 'COMPLETED', 'has no COA document'],
    [
      'unapproved COA',
      { status: CoaStatus.PENDING, expiryDate: null },
      'COMPLETED',
      'latest COA is not approved',
    ],
    [
      'unfinished analysis',
      { status: CoaStatus.APPROVED, expiryDate: null },
      'WAITING',
      'analysis is not complete',
    ],
    [
      'expired COA',
      { status: CoaStatus.APPROVED, expiryDate: new Date('2020-01-01') },
      'COMPLETED',
      'COA has expired',
    ],
  ] as const)(
    'rejects an outgoing movement when lot release conditions fail: %s',
    async (_caseName, coa, analysisStatus, message) => {
      transaction.coaDocument.findFirst.mockResolvedValueOnce(coa);
      transaction.rawMaterial.findFirst.mockResolvedValueOnce({
        ...rawMaterial,
        analysisStatus,
      });

      await expect(createMovement(StockMovementType.OUT, 5)).rejects.toThrow(
        message,
      );

      expect(transaction.stockMovement.create).not.toHaveBeenCalled();
      expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    },
  );

  it('requires a unit matching the material before recording movement', async () => {
    await expect(
      service.create(rawMaterialId, {
        idempotencyKey: '00000000-0000-4000-8000-000000000001',
        type: StockMovementType.IN,
        quantity: 1,
        unit: 'lb',
        reason: 'Receipt',
      }),
    ).rejects.toThrow(
      'Unit mismatch. Raw material unit is kg, but lb was provided.',
    );

    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
  });

  it('rejects invalid quantity, unit and reason before opening a transaction', async () => {
    await expect(
      service.create(rawMaterialId, {
        type: StockMovementType.OUT,
        quantity: 0,
        unit: 'kg',
        reason: 'Receipt',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create(rawMaterialId, {
        type: StockMovementType.ADJUSTMENT,
        quantity: -1,
        unit: 'kg',
        reason: 'Cycle count',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create(rawMaterialId, {
        type: StockMovementType.IN,
        quantity: 1,
        unit: '  ',
        reason: 'Receipt',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create(rawMaterialId, {
        type: StockMovementType.IN,
        quantity: 1,
        unit: 'kg',
        reason: '  ',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a concurrent stock change without committing the movement', async () => {
    transaction.rawMaterial.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(
      createMovement(StockMovementType.OUT, 5),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(transaction.stockMovement.create).toHaveBeenCalledTimes(1);
    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe('StockMovementService.reverse', () => {
  const rawMaterialId = 'raw-material-1';
  const movementId = 'movement-original';
  const before = { total: 100, available: 50, reserved: 20 };
  const after = { total: 110, available: 60, reserved: 20 };
  const original = {
    id: movementId,
    type: 'IN',
    quantity: 10,
    unit: 'kg',
    referenceNo: 'REF-001',
    reversesMovementId: null,
    balanceBefore: before,
    balanceAfter: after,
  };
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    rawMaterial: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      updateMany: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    stockMovement: {
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      create: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
  };
  const prisma = {
    stockMovement: {
      findUnique: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
    $transaction:
      jest.fn<
        (
          callback: (client: typeof transaction) => Promise<unknown>,
        ) => Promise<unknown>
      >(),
  };
  let service: StockMovementService;

  function reverse(reason = '  Wrong receipt quantity  ') {
    return service.reverse(rawMaterialId, movementId, {
      idempotencyKey: '00000000-0000-4000-8000-000000000002',
      reason,
    });
  }

  beforeEach(() => {
    jest.resetAllMocks();
    transaction.$queryRaw.mockResolvedValue([{ id: rawMaterialId }]);
    transaction.rawMaterial.findFirst.mockResolvedValue({
      id: rawMaterialId,
      quantity: after.total,
      remaining: after.available,
      reserved: after.reserved,
      unit: 'kg',
    });
    transaction.rawMaterial.updateMany.mockResolvedValue({ count: 1 });
    transaction.stockMovement.findUnique.mockResolvedValue(null);
    transaction.stockMovement.findFirst
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce({ id: movementId });
    transaction.stockMovement.create.mockResolvedValue({
      id: 'movement-reversal',
      type: 'REVERSAL',
      reversesMovementId: movementId,
    });
    prisma.stockMovement.findUnique.mockResolvedValue(null);
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    );
    service = new StockMovementService(prisma as unknown as PrismaService);
  });

  it('restores the exact prior balance and appends a linked reversal', async () => {
    await expect(reverse()).resolves.toMatchObject({
      id: 'movement-reversal',
      type: 'REVERSAL',
      reversesMovementId: movementId,
    });

    expect(transaction.rawMaterial.updateMany).toHaveBeenCalledWith({
      where: {
        id: rawMaterialId,
        factoryId: 'default-factory',
        archivedAt: null,
        unit: 'kg',
        quantity: after.total,
        remaining: after.available,
        reserved: after.reserved,
      },
      data: {
        quantity: before.total,
        remaining: before.available,
        reserved: before.reserved,
      },
    });
    expect(transaction.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        rawMaterialId,
        type: 'REVERSAL',
        quantity: original.quantity,
        reversesMovementId: movementId,
        reason: 'Wrong receipt quantity',
        balanceBefore: after,
        balanceAfter: before,
      }),
    });
  });

  it('returns the prior reversal for the same idempotency key and request', async () => {
    const reason = 'Wrong receipt quantity';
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
    const previous = { id: 'movement-reversal', requestHash };
    transaction.stockMovement.findUnique.mockResolvedValueOnce(previous);

    await expect(reverse()).resolves.toBe(previous);
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('blocks reversal when a later stock movement exists', async () => {
    transaction.stockMovement.findFirst
      .mockReset()
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce({ id: 'movement-later' });

    await expect(reverse()).rejects.toThrow(
      'Reverse later stock movements first so the balance can be restored safely.',
    );
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('requires saved balance snapshots for legacy movements', async () => {
    transaction.stockMovement.findFirst
      .mockReset()
      .mockResolvedValueOnce({ ...original, balanceBefore: null })
      .mockResolvedValueOnce({ id: movementId });

    await expect(reverse()).rejects.toThrow(
      'This older movement has no saved balance snapshot',
    );
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });

  it('does not allow an original movement to be reversed twice', async () => {
    transaction.stockMovement.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'movement-existing-reversal' });

    await expect(reverse()).rejects.toThrow(
      'This stock movement has already been reversed.',
    );
    expect(transaction.rawMaterial.updateMany).not.toHaveBeenCalled();
    expect(transaction.stockMovement.create).not.toHaveBeenCalled();
  });
});

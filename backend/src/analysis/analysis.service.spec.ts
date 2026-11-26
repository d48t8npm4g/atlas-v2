import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateAnalysisDto, UpdateAnalysisDto } from './dto/analysis.dto.js';
import { AnalysisService } from './analysis.service.js';

describe('AnalysisService results validation and updates', () => {
  const rawMaterialId = 'raw-material-1';
  const analysisId = 'analysis-1';
  const currentAnalysis = {
    id: analysisId,
    rawMaterialId,
    analysisNo: 'AN-001',
    laboratory: 'Lab A',
    analyst: 'Analyst A',
    analysisDate: new Date('2026-01-01T00:00:00.000Z'),
    resultSummary: 'Initial result',
    results: { ph: 7 },
  };
  const transaction = {
    $queryRaw: jest.fn<() => Promise<unknown>>(),
    labAnalysis: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
      update: jest.fn<(args: unknown) => Promise<unknown>>(),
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
    labAnalysis: {
      findFirst: jest.fn<(args: unknown) => Promise<unknown>>(),
    },
  };
  let service: AnalysisService;

  beforeEach(() => {
    jest.resetAllMocks();
    transaction.$queryRaw.mockResolvedValue([{ id: rawMaterialId }]);
    transaction.labAnalysis.findFirst.mockResolvedValue(currentAnalysis);
    transaction.labAnalysis.update.mockImplementation(({ data }) =>
      Promise.resolve({ ...currentAnalysis, ...data }),
    );
    prisma.rawMaterial.findFirst.mockResolvedValue({ id: rawMaterialId });
    prisma.labAnalysis.findFirst.mockResolvedValue(currentAnalysis);
    prisma.$transaction.mockImplementation(
      (callback: (client: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    );
    service = new AnalysisService(prisma as unknown as PrismaService);
  });

  it('accepts JSON results at the exact 64 KiB UTF-8 boundary', async () => {
    const results = { value: 'x'.repeat(65_524) };
    expect(Buffer.byteLength(JSON.stringify(results), 'utf8')).toBe(65_536);

    await service.update(rawMaterialId, analysisId, {
      results,
    } satisfies UpdateAnalysisDto);

    expect(transaction.labAnalysis.update).toHaveBeenCalledWith({
      where: { id: analysisId },
      data: expect.objectContaining({ results }),
    });
  });

  it('rejects results above 64 KiB by UTF-8 byte size before database access', async () => {
    const results = { value: 'é'.repeat(32_769) };

    await expect(
      service.create(rawMaterialId, {
        results,
      } satisfies CreateAnalysisDto),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prisma.rawMaterial.findFirst).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects analysis results deeper than 32 nested levels before database access', async () => {
    let results: unknown = 'value';
    for (let depth = 0; depth < 33; depth += 1) {
      results = { child: results };
    }

    await expect(
      service.create(rawMaterialId, {
        results: results as Prisma.InputJsonValue,
      }),
    ).rejects.toThrow('no more than 32 nested levels');

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects more than 10,000 JSON values before database access', async () => {
    const results = new Array(10_000).fill(1);

    await expect(
      service.create(rawMaterialId, {
        results,
      } satisfies CreateAnalysisDto),
    ).rejects.toThrow('no more than 32 nested levels or 10,000 values');

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects non-finite numbers in analysis results before database access', async () => {
    await expect(
      service.create(rawMaterialId, {
        results: { measurement: Number.POSITIVE_INFINITY },
      }),
    ).rejects.toThrow('cannot contain non-finite numbers');

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('clears explicitly emptied metadata and JSON results without erasing omitted fields', async () => {
    await service.update(rawMaterialId, analysisId, {
      analysisNo: '',
      laboratory: '',
      analyst: '',
      analysisDate: '',
      resultSummary: '',
      results: null,
    });

    expect(transaction.labAnalysis.update).toHaveBeenCalledWith({
      where: { id: analysisId },
      data: {
        analysisNo: null,
        laboratory: null,
        analyst: null,
        analysisDate: null,
        resultSummary: null,
        results: Prisma.DbNull,
      },
    });
  });

  it('preserves the existing results when the update omits the results field', async () => {
    await service.update(rawMaterialId, analysisId, {
      resultSummary: 'Updated summary',
    });

    expect(transaction.labAnalysis.update).toHaveBeenCalledWith({
      where: { id: analysisId },
      data: {
        analysisNo: undefined,
        laboratory: undefined,
        analyst: undefined,
        analysisDate: undefined,
        resultSummary: 'Updated summary',
        results: undefined,
      },
    });
  });
});

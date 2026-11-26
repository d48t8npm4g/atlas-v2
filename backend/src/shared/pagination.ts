import { BadRequestException } from '@nestjs/common';

export interface PaginationRequest {
  requestedPage: number;
  pageSize: number;
}

function parsePaginationInteger(
  value: unknown,
  fallback: number,
  field: 'Page' | 'Limit',
): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'number') return value;

  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }

  throw new BadRequestException(`${field} must be an integer.`);
}

export function normalizePagination(
  page: unknown,
  limit: unknown,
): PaginationRequest {
  const parsedPage = parsePaginationInteger(page, 1, 'Page');
  const pageSize = normalizeLimit(limit, 25);

  if (!Number.isSafeInteger(parsedPage) || parsedPage < 1) {
    throw new BadRequestException('Page must be a positive integer.');
  }

  return { requestedPage: parsedPage, pageSize };
}

export function normalizeLimit(value: unknown, fallback = 25): number {
  const pageSize = parsePaginationInteger(value, fallback, 'Limit');
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new BadRequestException(
      'Limit must be an integer between 1 and 100.',
    );
  }

  return pageSize;
}

export function resolveCurrentPage(
  requestedPage: number,
  total: number,
  pageSize: number,
): number {
  const totalPages = Math.ceil(total / pageSize);
  return totalPages === 0 ? 1 : Math.min(requestedPage, totalPages);
}

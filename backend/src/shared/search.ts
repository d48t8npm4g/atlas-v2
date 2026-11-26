import { BadRequestException } from '@nestjs/common';

export const MAX_SEARCH_TERM_LENGTH = 100;

export function normalizeOptionalText(
  value: unknown,
  field: string,
  maxLength = MAX_SEARCH_TERM_LENGTH,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} must be a single text value.`);
  }

  const normalized = value.trim();
  if (normalized && normalized.length > maxLength) {
    throw new BadRequestException(
      `${field} must be ${maxLength} characters or fewer.`,
    );
  }
  return normalized || undefined;
}

export function normalizeSearchTerm(
  value: unknown,
  field = 'Search',
): string | undefined {
  return normalizeOptionalText(value, field);
}

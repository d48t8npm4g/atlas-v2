import { BadRequestException } from '@nestjs/common';

export interface DateOnlyErrorMessages {
  format: string;
  invalid: string;
}

export function parseUtcDateOnlyBoundary(
  value: unknown,
  endExclusive: boolean,
  messages: DateOnlyErrorMessages,
): Date | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(messages.format);
  }
  const normalized = value.trim();
  if (!normalized) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw new BadRequestException(messages.format);
  }

  const [year, month, day] = normalized.split('-').map(Number);
  const parsed = new Date(0);
  parsed.setUTCHours(0, 0, 0, 0);
  parsed.setUTCFullYear(year, month - 1, day);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new BadRequestException(messages.invalid);
  }

  if (endExclusive) parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed;
}

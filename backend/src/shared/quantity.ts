import { Prisma } from '../generated/prisma/client.js';

export function addQuantities(left: number, right: number): number {
  return new Prisma.Decimal(left).plus(right).toNumber();
}

export function subtractQuantities(left: number, right: number): number {
  return new Prisma.Decimal(left).minus(right).toNumber();
}

export function quantitySumExceeds(
  left: number,
  right: number,
  maximum: number,
): boolean {
  return new Prisma.Decimal(left).plus(right).greaterThan(maximum);
}

export function quantityIsLessThan(left: number, right: number): boolean {
  return new Prisma.Decimal(left).lessThan(right);
}

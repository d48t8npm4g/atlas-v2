export type ProductionOutputVariance = {
  quantity: number;
  percent: number;
};

export function getProductionOutputVariance(
  plannedQuantity: number | null,
  actualQuantity: number | null,
): ProductionOutputVariance | null;
export function sumFiniteNumbers(values: readonly number[]): number | null;
export function formatSignedNumber(
  value: number,
  maximumFractionDigits: number,
): string;

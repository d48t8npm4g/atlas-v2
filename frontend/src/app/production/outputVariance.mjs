import {
  addQuantities,
  subtractQuantities,
} from "../../lib/decimal-quantity.mjs";

export function getProductionOutputVariance(plannedQuantity, actualQuantity) {
  if (
    plannedQuantity === null ||
    actualQuantity === null ||
    !Number.isFinite(plannedQuantity) ||
    !Number.isFinite(actualQuantity) ||
    plannedQuantity <= 0 ||
    actualQuantity <= 0
  ) {
    return null;
  }

  const quantity = subtractQuantities(actualQuantity, plannedQuantity);
  const rawPercent = (quantity / plannedQuantity) * 100;
  if (!Number.isFinite(quantity) || !Number.isFinite(rawPercent)) return null;
  const percent = Number(rawPercent.toPrecision(15));
  if (!Number.isFinite(percent)) return null;

  return { quantity, percent };
}

export function sumFiniteNumbers(values) {
  let total = 0;
  for (const value of values) {
    if (!Number.isFinite(value)) return null;
    total = addQuantities(total, value);
    if (!Number.isFinite(total)) return null;
  }
  return total;
}

export function formatSignedNumber(value, maximumFractionDigits) {
  if (!Number.isFinite(value)) return "—";
  const roundedValue = Number(value.toFixed(maximumFractionDigits));
  const formatted = roundedValue.toLocaleString("tr-TR", {
    maximumFractionDigits,
  });
  return roundedValue > 0 ? `+${formatted}` : formatted;
}

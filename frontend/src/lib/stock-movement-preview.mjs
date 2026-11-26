import {
  addQuantities,
  quantityIsLessThan,
  quantitySumExceeds,
  subtractQuantities,
} from "./decimal-quantity.mjs";

export function calculateStockMovementPreview({
  type,
  amount,
  quantity,
  remaining,
  reserved = 0,
  unit,
  releaseStatus,
}) {
  if (!Number.isFinite(amount)) {
    return {
      total: null,
      available: null,
      reserved,
      error: "Enter a finite quantity to preview this movement.",
    };
  }

  let total = quantity;
  let available = remaining;
  let nextReserved = reserved;
  let error = "";

  if (amount < 0) error = "Quantity cannot be negative.";
  else if (type !== "ADJUSTMENT" && amount === 0) {
    error = "Movement quantity must be greater than zero.";
  } else if (
    (type === "OUT" || type === "RESERVATION") &&
    releaseStatus !== "AVAILABLE"
  ) {
    const status = releaseStatus
      ? releaseStatus.replace(/_/g, " ")
      : "unavailable";
    error = `This lot is ${status} and cannot be consumed or reserved.`;
  }

  if (type === "IN") {
    total = addQuantities(total, amount);
    available = addQuantities(available, amount);
  } else if (type === "OUT") {
    available = subtractQuantities(available, amount);
    if (!error && quantityIsLessThan(remaining, amount)) {
      error = "Movement exceeds available stock.";
    }
  } else if (type === "ADJUSTMENT") {
    available = amount;
    if (!error && quantitySumExceeds(amount, reserved, quantity)) {
      error = `Available plus reserved stock cannot exceed ${quantity} ${unit}.`;
    }
  } else if (type === "RESERVATION") {
    available = subtractQuantities(available, amount);
    nextReserved = addQuantities(nextReserved, amount);
    if (!error && quantityIsLessThan(remaining, amount)) {
      error = "Reservation exceeds available stock.";
    }
  } else if (type === "RELEASE") {
    available = addQuantities(available, amount);
    nextReserved = subtractQuantities(nextReserved, amount);
    if (!error && quantityIsLessThan(reserved, amount)) {
      error = "Release exceeds reserved stock.";
    }
  } else {
    error = "Unknown stock movement type.";
  }

  if (![total, available, nextReserved].every(Number.isFinite)) {
    return {
      total: null,
      available: null,
      reserved: null,
      error: "This movement would exceed the supported stock range.",
    };
  }

  return { total, available, reserved: nextReserved, error };
}

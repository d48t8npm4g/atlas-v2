import assert from "node:assert/strict";
import test from "node:test";
import { calculateStockMovementPreview } from "./stock-movement-preview.mjs";

const availableLot = {
  quantity: 0.3,
  remaining: 0.3,
  reserved: 0,
  unit: "kg",
  releaseStatus: "AVAILABLE",
};

test("accepts an adjustment at an exact decimal stock boundary", () => {
  const preview = calculateStockMovementPreview({
    ...availableLot,
    type: "ADJUSTMENT",
    amount: 0.1,
    reserved: 0.2,
  });

  assert.equal(preview.error, "");
  assert.deepEqual(preview, {
    total: 0.3,
    available: 0.1,
    reserved: 0.2,
    error: "",
  });
});

test("rejects a real adjustment overage", () => {
  const preview = calculateStockMovementPreview({
    ...availableLot,
    type: "ADJUSTMENT",
    amount: 0.10000000000000005,
    reserved: 0.2,
  });

  assert.equal(
    preview.error,
    "Available plus reserved stock cannot exceed 0.3 kg.",
  );
});

test("previews fractional reservation and release balances exactly", () => {
  const reservation = calculateStockMovementPreview({
    ...availableLot,
    type: "RESERVATION",
    amount: 0.2,
  });
  const release = calculateStockMovementPreview({
    ...availableLot,
    type: "RELEASE",
    amount: 0.2,
    remaining: 0.1,
    reserved: 0.2,
  });

  assert.deepEqual(reservation, {
    total: 0.3,
    available: 0.1,
    reserved: 0.2,
    error: "",
  });
  assert.deepEqual(release, {
    total: 0.3,
    available: 0.3,
    reserved: 0,
    error: "",
  });
});

test("rejects outgoing and reservation amounts beyond decimal availability", () => {
  for (const type of ["OUT", "RESERVATION"]) {
    const preview = calculateStockMovementPreview({
      ...availableLot,
      type,
      amount: 0.30000000000000004,
      remaining: 0.3,
    });

    assert.notEqual(preview.error, "");
  }
});

test("requires a released lot for consumption and reservation", () => {
  const preview = calculateStockMovementPreview({
    ...availableLot,
    type: "RESERVATION",
    amount: 0.1,
    releaseStatus: "QUARANTINE",
  });

  assert.match(preview.error, /QUARANTINE/);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  addQuantities,
  quantityIsLessThan,
  quantitySumExceeds,
  subtractQuantities,
} from "./decimal-quantity.mjs";

test("fractional stock arithmetic follows decimal input values", () => {
  assert.equal(addQuantities(0.1, 0.2), 0.3);
  assert.equal(subtractQuantities(0.3, 0.1), 0.2);
});

test("exact available plus reserved boundary is accepted", () => {
  assert.equal(quantitySumExceeds(0.1, 0.2, 0.3), false);
  assert.equal(quantitySumExceeds(0.1, 0.20000000000000004, 0.3), true);
});

test("fractional comparisons support exponent-form values", () => {
  assert.equal(addQuantities(1e-7, 2e-7), 3e-7);
  assert.equal(quantityIsLessThan(0.3, 0.30000000000000004), true);
});

test("rejects non-finite arithmetic inputs", () => {
  assert.throws(() => addQuantities(1, Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => quantitySumExceeds(1, 0, Number.NaN), TypeError);
});

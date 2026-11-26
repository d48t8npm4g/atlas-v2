import assert from "node:assert/strict";
import test from "node:test";
import {
  formatSignedNumber,
  getProductionOutputVariance,
  sumFiniteNumbers,
} from "./outputVariance.mjs";

test("calculates production output variance with decimal stock arithmetic", () => {
  assert.deepEqual(getProductionOutputVariance(0.1, 0.3), {
    quantity: 0.2,
    percent: 200,
  });
  assert.equal(formatSignedNumber(0.2, 3), "+0,2");
});

test("sums dashboard output values without binary float tails", () => {
  assert.equal(sumFiniteNumbers([0.1, 0.2]), 0.3);
  assert.equal(sumFiniteNumbers([0.1, Number.NaN]), null);
});

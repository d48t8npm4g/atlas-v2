import { describe, expect, it } from '@jest/globals';
import {
  addQuantities,
  quantityIsLessThan,
  quantitySumExceeds,
  subtractQuantities,
} from './quantity.js';

describe('quantity arithmetic', () => {
  it('adds and subtracts fractional quantities without binary float artifacts', () => {
    expect(addQuantities(0.1, 0.2)).toBe(0.3);
    expect(subtractQuantities(0.3, 0.1)).toBe(0.2);
  });

  it('allows an exact balance and rejects an actual overage', () => {
    expect(quantitySumExceeds(0.1, 0.2, 0.3)).toBe(false);
    expect(quantitySumExceeds(0.1, 0.20000000000000004, 0.3)).toBe(true);
  });

  it('compares nearby fractional values by their decimal values', () => {
    expect(quantityIsLessThan(0.3, 0.30000000000000004)).toBe(true);
    expect(quantityIsLessThan(0.3, 0.3)).toBe(false);
  });
});

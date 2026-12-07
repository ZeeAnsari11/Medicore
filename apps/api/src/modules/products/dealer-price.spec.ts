import { DEALER_PRICE_PERCENT, dealerPriceFromCp } from '@medicore/shared-types';

describe('dealerPriceFromCp', () => {
  it('is the cost price plus 6%', () => {
    expect(DEALER_PRICE_PERCENT).toBe(6);
    expect(dealerPriceFromCp(100)).toBe(106);
    expect(dealerPriceFromCp(1000)).toBe(1060);
  });

  it('is a whole number, rounding half up: 361 + 6% is 382.66, so 383', () => {
    expect(dealerPriceFromCp(361)).toBe(383);
    expect(dealerPriceFromCp(250)).toBe(265);
    expect(dealerPriceFromCp(75)).toBe(80); // 79.5
  });

  it('is 0 for a product with no cost price yet', () => {
    expect(dealerPriceFromCp(0)).toBe(0);
  });
});

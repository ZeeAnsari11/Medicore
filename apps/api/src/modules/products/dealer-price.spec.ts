import { DEALER_PRICE_PERCENT, dealerPriceFromCp } from '@medicore/shared-types';

describe('dealerPriceFromCp', () => {
  it('is the cost price plus 6%', () => {
    expect(DEALER_PRICE_PERCENT).toBe(6);
    expect(dealerPriceFromCp(100)).toBe(106);
    expect(dealerPriceFromCp(1000)).toBe(1060);
  });

  it('keeps up to 2 decimals and no padding: 361 + 6% is 382.66, 75 + 6% is 79.5', () => {
    expect(dealerPriceFromCp(361)).toBe(382.66);
    expect(dealerPriceFromCp(250)).toBe(265);
    expect(dealerPriceFromCp(75)).toBe(79.5)
  });

  it('is 0 for a product with no cost price yet', () => {
    expect(dealerPriceFromCp(0)).toBe(0);
  });
});

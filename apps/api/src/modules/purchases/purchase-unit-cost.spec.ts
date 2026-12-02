import { lineUnitCost } from './purchases.service';

describe('lineUnitCost', () => {
  it('is the rate less the discount: 8% off 425 is 391', () => {
    expect(lineUnitCost({ purchasePrice: 425, discountPercent: 8 })).toBe(391);
  });

  it('is the rate itself when there is no discount', () => {
    expect(lineUnitCost({ purchasePrice: 425 })).toBe(425);
    expect(lineUnitCost({ purchasePrice: 425, discountPercent: 0 })).toBe(425);
  });

  it('rounds to two decimals', () => {
    expect(lineUnitCost({ purchasePrice: 99.99, discountPercent: 7.5 })).toBe(92.49);
  });
});

import { lineUnitCost, tpFromCp } from './purchases.service';

describe('lineUnitCost', () => {
  it('is the rate less the discount: 8% off 425 is 391', () => {
    expect(lineUnitCost({ purchasePrice: 425, discountPercent: 8 })).toBe(391);
  });

  it('is the rate itself when there is no discount', () => {
    expect(lineUnitCost({ purchasePrice: 425 })).toBe(425);
    expect(lineUnitCost({ purchasePrice: 425, discountPercent: 0 })).toBe(425);
  });

  it('uses the branch percentage when the setting is on, with or without a line discount', () => {
    expect(lineUnitCost({ purchasePrice: 400 }, 15)).toBe(340);
    expect(lineUnitCost({ purchasePrice: 400, discountPercent: 0 }, 15)).toBe(340);
    expect(lineUnitCost({ purchasePrice: 425, discountPercent: 8 }, 15)).toBe(361);
  });

  it('uses the line discount when the setting is off, and the rate itself with neither', () => {
    expect(lineUnitCost({ purchasePrice: 425, discountPercent: 8 }, 0)).toBe(391);
    expect(lineUnitCost({ purchasePrice: 400 }, 0)).toBe(400);
  });

  it('is a whole number, rounding half up: 8% off 430 is 395.6, so 396', () => {
    expect(lineUnitCost({ purchasePrice: 430, discountPercent: 8 })).toBe(396);
    expect(lineUnitCost({ purchasePrice: 99.99, discountPercent: 7.5 })).toBe(92);
    expect(lineUnitCost({ purchasePrice: 100, discountPercent: 12.5 })).toBe(88);
  });
});

describe('tpFromCp', () => {
  it('is the TP whose CP at the branch percentage is the given CP: 361 at 15% is 425', () => {
    expect(tpFromCp(361, 15)).toBe(425);
  });

  it('is the CP itself when there is no percentage to work from', () => {
    expect(tpFromCp(361, 0)).toBe(361);
  });
});

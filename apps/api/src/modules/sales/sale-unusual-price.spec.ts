import { isUnusualPrice } from './sales.service';

describe('isUnusualPrice', () => {
  // The product: TP 70.
  it('flags a first sale below the TP', () => {
    expect(isUnusualPrice(65, 70)).toBe(true);
  });

  it('does not flag a sale at the TP', () => {
    expect(isUnusualPrice(70, 70)).toBe(false);
  });

  it("does not flag the same price the customer paid last time (65 again after 65)", () => {
    expect(isUnusualPrice(65, 70, 65)).toBe(false);
  });

  it('flags a price that differs from the last one and from the TP (67 or 63 after 65)', () => {
    expect(isUnusualPrice(67, 70, 65)).toBe(true);
    expect(isUnusualPrice(63, 70, 65)).toBe(true);
  });

  it('follows the TP when it changes: 80 is usual at TP 80, 76 is not', () => {
    expect(isUnusualPrice(80, 80, 63)).toBe(false);
    expect(isUnusualPrice(76, 80, 63)).toBe(true);
  });
});

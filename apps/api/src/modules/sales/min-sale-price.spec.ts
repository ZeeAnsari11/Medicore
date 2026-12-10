import { minSalePrice } from './min-sale-price';

describe('minSalePrice', () => {
  it('is the dealer price (CP + 6%) for an order booker: CP 391 gives 414.46', () => {
    expect(minSalePrice(391, false)).toBe(414.46);
  });

  it('is the cost price for an admin: CP 391 stays 391', () => {
    expect(minSalePrice(391, true)).toBe(391);
  });

  it('keeps up to 2 decimals for either', () => {
    expect(minSalePrice(390.6, true)).toBe(390.6);
    expect(minSalePrice(361, false)).toBe(382.66);
  });
});

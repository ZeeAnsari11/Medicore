import { minSalePrice } from './min-sale-price';

describe('minSalePrice', () => {
  it('is the dealer price (CP + 6%) for an order booker: CP 391 gives 414', () => {
    expect(minSalePrice(391, false)).toBe(414);
  });

  it('is the cost price for an admin: CP 391 stays 391', () => {
    expect(minSalePrice(391, true)).toBe(391);
  });

  it('is whole rupees for either', () => {
    expect(minSalePrice(390.6, true)).toBe(391);
    expect(minSalePrice(361, false)).toBe(383);
  });
});

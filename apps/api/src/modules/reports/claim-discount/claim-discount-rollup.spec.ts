import { groupByManufacturer, netDiscount } from './claim-discount-rollup';
import type { ClaimDiscountRow } from '@medicore/shared-types';

const flow = (quantity: number, amount: number, saleId = 's1', productId = 'p1', batchId = 'b1') => ({ saleId, productId, batchId, quantity, amount });

describe('netDiscount', () => {
  it('adds the lines of one sale/product/batch', () => {
    const net = netDiscount([flow(5, 10), flow(5, 20)], []);
    expect(net.get('s1|p1|b1')).toEqual({ quantity: 10, amount: 30 });
  });

  it('takes the discount of returned units off, pro-rata', () => {
    const net = netDiscount([flow(10, 100)], [flow(4, 0)]);
    expect(net.get('s1|p1|b1')).toEqual({ quantity: 6, amount: 60 });
  });

  it('drops a line that was returned in full', () => {
    expect(netDiscount([flow(10, 100)], [flow(10, 0)]).size).toBe(0);
  });

  it('ignores returns of a line that had no discount', () => {
    const net = netDiscount([flow(10, 100)], [flow(3, 0, 's2')]);
    expect(net.size).toBe(1);
  });
});

describe('groupByManufacturer', () => {
  const row = (productId: string, manufacturerId: string, quantity: number, amount: number): ClaimDiscountRow => ({
    key: `s|${productId}|b`,
    saleId: 's',
    invoiceNumber: '1',
    saleDate: '2026-12-01T00:00:00.000Z',
    manufacturerId,
    manufacturerName: manufacturerId.toUpperCase(),
    productId,
    productName: productId,
    batchId: 'b',
    batchNumber: 'B',
    quantity,
    unitPrice: 10,
    discountPercent: 10,
    amount,
    vendors: [],
    claimed: false,
  });

  it('totals per manufacturer and in all', () => {
    const { groups, totals } = groupByManufacturer([row('p1', 'm1', 5, 10), row('p2', 'm1', 3, 6), row('p3', 'm2', 2, 4)]);
    expect(groups.map((g) => [g.manufacturerName, g.quantity, g.amount])).toEqual([['M1', 8, 16], ['M2', 2, 4]]);
    expect(totals).toEqual({ quantity: 10, amount: 20 });
  });
});

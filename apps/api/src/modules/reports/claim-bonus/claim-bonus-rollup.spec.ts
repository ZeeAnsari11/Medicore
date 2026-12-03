import type { ClaimBonusRow } from '@medicore/shared-types';
import { bonusKey, groupByManufacturer, netBonus, splitBonusKey } from './claim-bonus-rollup';

const row = (over: Partial<ClaimBonusRow>): ClaimBonusRow => ({
  key: 'k',
  saleId: 's1',
  invoiceNumber: '0001',
  saleDate: '2026-12-01T00:00:00.000Z',
  manufacturerId: 'm1',
  manufacturerName: 'XYZ',
  productId: 'p1',
  productName: 'Panadol',
  batchId: 'b1',
  batchNumber: 'B-1',
  quantity: 10,
  cp: 5,
  tp: 8,
  valueCp: 50,
  valueTp: 80,
  vendors: [],
  claimed: false,
  ...over,
});

describe('netBonus', () => {
  it('adds the bonus of the same sale/product/batch', () => {
    const net = netBonus(
      [
        { saleId: 's1', productId: 'p1', batchId: 'b1', quantity: 4 },
        { saleId: 's1', productId: 'p1', batchId: 'b1', quantity: 6 },
      ],
      [],
    );
    expect(net.get(bonusKey('s1', 'p1', 'b1'))).toBe(10);
  });

  it('takes off bonus the customer returned, and drops a line that returns to nothing', () => {
    const net = netBonus(
      [
        { saleId: 's1', productId: 'p1', batchId: 'b1', quantity: 10 },
        { saleId: 's2', productId: 'p1', batchId: 'b1', quantity: 3 },
      ],
      [
        { saleId: 's1', productId: 'p1', batchId: 'b1', quantity: 4 },
        { saleId: 's2', productId: 'p1', batchId: 'b1', quantity: 3 },
      ],
    );
    expect(net.get(bonusKey('s1', 'p1', 'b1'))).toBe(6);
    expect(net.has(bonusKey('s2', 'p1', 'b1'))).toBe(false);
  });

  it('ignores a return that has no matching sale line', () => {
    expect(netBonus([], [{ saleId: 's9', productId: 'p1', batchId: 'b1', quantity: 2 }]).size).toBe(0);
  });
});

describe('splitBonusKey', () => {
  it('is the reverse of bonusKey', () => {
    expect(splitBonusKey(bonusKey('s1', 'p1', 'b1'))).toEqual({ saleId: 's1', productId: 'p1', batchId: 'b1' });
  });
});

describe('groupByManufacturer', () => {
  it('totals per manufacturer and product, with values', () => {
    const { groups, totals } = groupByManufacturer(
      [
        row({ saleId: 's1' }),
        row({ saleId: 's2', quantity: 5, valueCp: 25, valueTp: 40 }),
        row({ manufacturerId: 'm2', manufacturerName: 'ABC', productId: 'p2', productName: 'Brufen', quantity: 2, valueCp: 4, valueTp: 6 }),
      ],
      true,
    );
    expect(groups.map((g) => g.manufacturerName)).toEqual(['ABC', 'XYZ']);
    const xyz = groups.find((g) => g.manufacturerName === 'XYZ')!;
    expect(xyz.quantity).toBe(15);
    expect(xyz.valueCp).toBe(75);
    expect(xyz.products).toHaveLength(1);
    expect(totals).toEqual({ quantity: 17, valueCp: 79, valueTp: 126 });
  });

  it('leaves values out when they may not be shown', () => {
    const { groups, totals } = groupByManufacturer([row({})], false);
    expect(groups[0].valueCp).toBeUndefined();
    expect(totals).toEqual({ quantity: 10 });
  });
});

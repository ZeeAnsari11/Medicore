import type { ClaimBonusRow } from '@medicore/shared-types';
import { allocateCovered, bonusKey, groupByManufacturer, netBonus, splitBonusKey } from './claim-bonus-rollup';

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
  given: 10,
  covered: 0,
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

describe('allocateCovered', () => {
  const line = (key: string, given: number, saleDate: string, over: Partial<Parameters<typeof allocateCovered>[0][number]> = {}) => ({
    key,
    productId: 'p1',
    saleDate,
    invoiceNumber: key,
    given,
    claimed: false,
    ...over,
  });

  it('covers everything given when the vendor gave as much (vendor 1, given 1)', () => {
    expect(allocateCovered([line('a', 1, '2026-12-01')], new Map([['p1', 1]])).get('a')).toBe(1);
  });

  it('leaves the excess claimable (vendor 1, given 3 -> covered 1)', () => {
    expect(allocateCovered([line('a', 3, '2026-12-01')], new Map([['p1', 1]])).get('a')).toBe(1);
  });

  it('covers nothing without a vendor bonus', () => {
    expect(allocateCovered([line('a', 3, '2026-12-01')], new Map()).size).toBe(0);
  });

  it('uses the pool oldest sale first', () => {
    const out = allocateCovered([line('late', 2, '2026-12-05'), line('early', 2, '2026-12-01')], new Map([['p1', 3]]));
    expect(out.get('early')).toBe(2);
    expect(out.get('late')).toBe(1);
  });

  it('keeps a claimed line at the share it was claimed with, and that share still uses the pool', () => {
    const out = allocateCovered(
      [line('old', 3, '2026-12-01', { claimed: true, coveredAtClaim: 1 }), line('new', 2, '2026-12-05')],
      new Map([['p1', 2]]),
    );
    expect(out.get('old')).toBe(1);
    expect(out.get('new')).toBe(1);
  });

  it('keeps products apart', () => {
    const out = allocateCovered([line('a', 2, '2026-12-01', { productId: 'p2' })], new Map([['p1', 5]]));
    expect(out.size).toBe(0);
  });
});

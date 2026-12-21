import { batchTp, floorCp, highestTp } from './sale-rate';

describe('sale rate', () => {
  const batches = [
    { quantity: 9, sellingPrice: 50, purchasePrice: 42.5 },
    { quantity: 9, sellingPrice: 90, purchasePrice: 76.5 },
    { quantity: 11, sellingPrice: 100, purchasePrice: 85 },
  ];

  it('highest TP is the dearest TP among batches in stock', () => {
    expect(highestTp(batches, 70)).toBe(100);
    expect(highestTp([{ quantity: 0, sellingPrice: 120 }, ...batches], 70)).toBe(100);
  });

  it('a batch with no TP stands in with the product TP; no batches at all gives the product TP', () => {
    expect(highestTp([{ quantity: 3 }, { quantity: 2, sellingPrice: 60 }], 80)).toBe(80);
    expect(highestTp([], 80)).toBe(80);
  });

  it('batch wise takes the TP of the batch drawn from', () => {
    expect(batchTp([batches[0]], 100)).toBe(50);
    expect(batchTp([batches[0], batches[1]], 100)).toBe(90);
    expect(batchTp([{}], 100)).toBe(100);
  });

  it('batch wise floors the price at the drawn batch CP; highest TP at the product CP', () => {
    expect(floorCp('BATCH_WISE', [batches[0]], 85)).toBe(42.5);
    expect(floorCp('HIGHEST_TP', [batches[0]], 85)).toBe(85);
    expect(floorCp('BATCH_WISE', [], 85)).toBe(85);
  });
});

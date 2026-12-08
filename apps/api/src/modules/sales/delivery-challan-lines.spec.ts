import { plannedFromItem } from './sales.service';

const expiry = new Date('2027-01-31');
const item = (over: Partial<Parameters<typeof plannedFromItem>[0]> = {}) => ({
  productId: '665f1c2e8b3a4d0012345678',
  productName: 'Panadol',
  quantity: 5,
  unitPrice: 22,
  allocationMode: 'FEFO',
  batchAllocations: [{ batchId: 'b1', batchNumber: 'B-1', expiryDate: expiry, quantity: 5 }],
  ...over,
});

describe('plannedFromItem (a delivery challan line carried into a sale)', () => {
  it('keeps the quantity, price and batches, so no stock has to be planned again', () => {
    const line = plannedFromItem(item());
    expect(line.quantity).toBe(5);
    expect(line.unitPrice).toBe(22);
    expect(line.allocations).toEqual([{ batchId: 'b1', batchNumber: 'B-1', expiryDate: expiry, quantity: 5 }]);
    expect(line.bonusAllocations).toEqual([]);
    expect(line.lineTotal).toBe(110);
  });

  it('works the line out in whole rupees like a new sale line (discount, then tax)', () => {
    const line = plannedFromItem(item({ discountPercent: 10, taxPercent: 5 }));
    expect(line.lineSubtotal).toBe(110);
    expect(line.lineDiscount).toBe(11);
    expect(line.lineTax).toBe(5); // 99 * 5% = 4.95 -> 5
    expect(line.lineTotal).toBe(104);
  });

  it('carries free units and their batches', () => {
    const line = plannedFromItem(item({ bonusQuantity: 1, bonusAllocations: [{ batchId: 'b2', batchNumber: 'B-2', expiryDate: expiry, quantity: 1 }] }));
    expect(line.bonusQuantity).toBe(1);
    expect(line.bonusAllocations).toHaveLength(1);
    expect(line.lineTotal).toBe(110);
  });
});

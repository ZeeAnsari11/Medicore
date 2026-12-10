import { spreadUnitCost } from './purchase-bonus';

describe('spreadUnitCost', () => {
  it('is the plain cost without a vendor bonus', () => {
    expect(spreadUnitCost(100, 10, 0)).toBe(100);
  });

  it('spreads the paid cost over paid and free units (pay for 10, get 11: 1000 / 11, not rounded)', () => {
    expect(spreadUnitCost(100, 10, 1)).toBe(90.9090909090909);
  });

  it('keeps the cost when nothing was paid for', () => {
    expect(spreadUnitCost(100, 0, 5)).toBe(100);
  });
});

import { allocateOldestFirst } from './allocate-oldest-first';

const bills = [
  { id: 'po1', balance: 500 },
  { id: 'po2', balance: 1000 },
  { id: 'po3', balance: 1500 },
];

describe('allocateOldestFirst', () => {
  it('settles every bill when the lump sum equals the total owed', () => {
    expect(allocateOldestFirst(3000, bills)).toEqual([
      { id: 'po1', amount: 500 },
      { id: 'po2', amount: 1000 },
      { id: 'po3', amount: 1500 },
    ]);
  });
  it('pays the oldest first and part-pays the next', () => {
    expect(allocateOldestFirst(1200, bills)).toEqual([
      { id: 'po1', amount: 500 },
      { id: 'po2', amount: 700 },
    ]);
  });
  it('leaves any excess unallocated (held as an advance by the caller)', () => {
    const allocated = allocateOldestFirst(3500, bills);
    expect(allocated.reduce((s, a) => s + a.amount, 0)).toBe(3000);
  });
  it('skips bills with nothing owed and allocates nothing for no bills', () => {
    expect(allocateOldestFirst(100, [{ id: 'paid', balance: 0 }, { id: 'po', balance: 80 }])).toEqual([{ id: 'po', amount: 80 }]);
    expect(allocateOldestFirst(100, [])).toEqual([]);
  });
});

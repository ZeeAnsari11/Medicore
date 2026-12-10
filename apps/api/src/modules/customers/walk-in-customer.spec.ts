import { ensureWalkInCustomer } from './walk-in-customer';

const tenantId = '64b000000000000000000001';
const branchId = '64b000000000000000000002';

const model = (found: unknown, create: jest.Mock = jest.fn()) =>
  ({ findOne: jest.fn(() => ({ session: jest.fn().mockResolvedValue(found) })), create }) as never;

describe('ensureWalkInCustomer', () => {
  it('returns the branch walk-in customer when it exists and creates nothing', async () => {
    const existing = { id: 'w1' };
    const create = jest.fn();
    expect(await ensureWalkInCustomer(model(existing, create), tenantId, branchId)).toBe(existing);
    expect(create).not.toHaveBeenCalled();
  });

  it('creates it for a branch that has none', async () => {
    const created = { id: 'w2' };
    const create = jest.fn().mockResolvedValue([created]);
    expect(await ensureWalkInCustomer(model(null, create), tenantId, branchId)).toBe(created);
    expect(create.mock.calls[0][0][0]).toMatchObject({ name: 'Walk-in Customer', isWalkIn: true });
  });

  it('reads the winner when two requests create it at once', async () => {
    const winner = { id: 'w3' };
    const find = jest.fn().mockReturnValueOnce({ session: jest.fn().mockResolvedValue(null) }).mockReturnValueOnce({ session: jest.fn().mockResolvedValue(winner) });
    const create = jest.fn().mockRejectedValue({ code: 11000 });
    expect(await ensureWalkInCustomer({ findOne: find, create } as never, tenantId, branchId)).toBe(winner);
  });
});

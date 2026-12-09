import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { ExpensesService } from './expenses.service';

// The Mongoose schema decorators can't be evaluated under this jest config; the service is tested with mocked collaborators.
jest.mock('./schemas/expense.schema', () => ({ Expense: { name: 'Expense' } }));
jest.mock('./schemas/account.schema', () => ({ Account: { name: 'Account' } }));
jest.mock('./schemas/expense-category.schema', () => ({ ExpenseCategory: { name: 'ExpenseCategory' } }));
jest.mock('../vendors/schemas/vendor.schema', () => ({ Vendor: { name: 'Vendor' } }));
jest.mock('../branches/schemas/branch.schema', () => ({ Branch: { name: 'Branch' } }));
jest.mock('../tenants/schemas/tenant.schema', () => ({ Tenant: { name: 'Tenant' } }));
jest.mock('./expense-categories.service', () => ({ ExpenseCategoriesService: class {} }));
jest.mock('./accounting-posting.service', () => ({ AccountingPostingService: class {} }));
jest.mock('../../common/sequence/sequence.service', () => ({ SequenceService: class {} }));

const tenantId = new Types.ObjectId().toString();
const OP = '0190a0a0-0000-7000-8000-000000000001';
const dto = (extra: Record<string, unknown> = {}) =>
  Object.assign(new CreateExpenseDto(), { amount: 100, paymentMethod: 'CASH', paymentAccountId: 'a1', description: 'Tea', ...extra });

/** The service with only what createExpense touches before its transaction. */
const build = (found: unknown, startSession: jest.Mock) => {
  const service = Object.create(ExpensesService.prototype) as any;
  service.expenseModel = { findOne: jest.fn().mockResolvedValue(found) };
  service.connection = { startSession };
  service.ensureExpenseNumbers = jest.fn().mockResolvedValue(undefined);
  return service;
};

describe('ExpensesService.createExpense replay (clientOpId)', () => {
  it('a replay returns the expense already recorded and posts nothing', async () => {
    const startSession = jest.fn();
    const found = { _id: 'e1' };
    const service = build(found, startSession);
    const out = await service.createExpense(tenantId, new Types.ObjectId().toString(), 'u1', dto({ clientOpId: OP, categoryId: 'c', subCategoryId: 's' }));
    expect(out).toBe(found);
    expect(service.expenseModel.findOne).toHaveBeenCalledWith({ tenantId: new Types.ObjectId(tenantId), clientOpId: OP });
    expect(startSession).not.toHaveBeenCalled();
  });

  it('without clientOpId it never looks for a replay (the web app is unchanged)', async () => {
    const service = build({ _id: 'e1' }, jest.fn());
    await expect(service.createExpense(tenantId, new Types.ObjectId().toString(), 'u1', dto())).rejects.toThrow('Choose an expense category');
    expect(service.expenseModel.findOne).not.toHaveBeenCalled();
  });

  it('a concurrent duplicate that loses the unique index returns the winner, not an error', async () => {
    const session = { withTransaction: jest.fn().mockRejectedValue({ code: 11000, keyPattern: { tenantId: 1, clientOpId: 1 } }), endSession: jest.fn() };
    const winner = { _id: 'e1' };
    const service = build(null, jest.fn().mockResolvedValue(session));
    service.expenseModel.findOne = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(winner);
    service.accountModel = { findOne: jest.fn().mockResolvedValue({ id: 'a', type: 'EXPENSE', isActive: true, name: 'Tea' }) };
    const out = await service.createExpense(tenantId, new Types.ObjectId().toString(), 'u1', dto({ clientOpId: OP, expenseAccountId: 'a' }));
    expect(out).toBe(winner);
    expect(session.endSession).toHaveBeenCalled();
  });

  it('accepts only a UUID clientOpId', async () => {
    const body = { amount: 1, paymentMethod: 'CASH', paymentAccountId: 'a', description: 'x', expenseAccountId: 'a' };
    expect(await validate(plainToInstance(CreateExpenseDto, { ...body, clientOpId: OP }))).toHaveLength(0);
    expect(await validate(plainToInstance(CreateExpenseDto, { ...body, clientOpId: 'nope' }))).toHaveLength(1);
    expect(await validate(plainToInstance(CreateExpenseDto, body))).toHaveLength(0);
  });
});

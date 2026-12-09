import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { BatchesService } from './batches.service';
import { CreateBatchAdjustmentDto } from './dto/create-batch-adjustment.dto';

// The Mongoose schema decorators can't be evaluated under this jest config; the service is tested with mocked collaborators.
jest.mock('./schemas/batch.schema', () => ({ Batch: { name: 'Batch' } }));
jest.mock('./schemas/stock-movement.schema', () => ({ StockMovement: { name: 'StockMovement' }, StockMovementType: {} }));
jest.mock('../products/schemas/product.schema', () => ({ Product: { name: 'Product' } }));

const tenantId = new Types.ObjectId().toString();
const OP = '0190a0a0-0000-7000-8000-000000000002';
const dto = (extra: Record<string, unknown> = {}) =>
  Object.assign(new CreateBatchAdjustmentDto(), { productId: 'p1', batchNumber: 'B1', expiryDate: '2030-01-01', operation: 'add', quantity: 5, ...extra });

const build = (movement: unknown, batch: unknown, startSession: jest.Mock) => {
  const service = Object.create(BatchesService.prototype) as any;
  service.stockMovementModel = { findOne: jest.fn().mockResolvedValue(movement) };
  service.batchModel = { findOne: jest.fn().mockResolvedValue(batch) };
  service.connection = { startSession };
  service.toBatchResponse = jest.fn().mockReturnValue({ id: 'b1', quantity: 15 });
  return service;
};

describe('BatchesService.applyAdjustment replay (clientOpId)', () => {
  it('a replay returns the batch the first copy changed and changes no stock', async () => {
    const startSession = jest.fn();
    const service = build({ batchId: 'b1' }, { _id: 'b1' }, startSession);
    const out = await service.applyAdjustment(tenantId, new Types.ObjectId().toString(), 'u1', dto({ clientOpId: OP }));
    expect(out).toEqual({ id: 'b1', quantity: 15 });
    expect(service.stockMovementModel.findOne).toHaveBeenCalledWith({ tenantId: new Types.ObjectId(tenantId), clientOpId: OP });
    expect(startSession).not.toHaveBeenCalled();
  });

  it('without clientOpId it never looks for a replay (the web app is unchanged)', async () => {
    const startSession = jest.fn().mockRejectedValue(new Error('stop here'));
    const service = build({ batchId: 'b1' }, { _id: 'b1' }, startSession);
    await expect(service.applyAdjustment(tenantId, new Types.ObjectId().toString(), 'u1', dto())).rejects.toThrow('stop here');
    expect(service.stockMovementModel.findOne).not.toHaveBeenCalled();
  });

  it('a concurrent duplicate that loses the unique index returns the winner, not an error', async () => {
    const session = { withTransaction: jest.fn().mockRejectedValue({ code: 11000, keyPattern: { tenantId: 1, clientOpId: 1 } }), endSession: jest.fn() };
    const service = build(null, { _id: 'b1' }, jest.fn().mockResolvedValue(session));
    service.stockMovementModel.findOne = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ batchId: 'b1' });
    const out = await service.applyAdjustment(tenantId, new Types.ObjectId().toString(), 'u1', dto({ clientOpId: OP }));
    expect(out).toEqual({ id: 'b1', quantity: 15 });
    expect(session.endSession).toHaveBeenCalled();
  });
});

describe('CreateBatchAdjustmentDto.clientOpId', () => {
  const base = { productId: '507f1f77bcf86cd799439011', batchNumber: 'B1', expiryDate: '2030-01-01', operation: 'add', quantity: 5 };
  const errorsOf = async (body: object) => (await validate(plainToInstance(CreateBatchAdjustmentDto, body))).map((e) => e.property);

  it('is optional', async () => expect(await errorsOf(base)).not.toContain('clientOpId'));
  it('accepts a UUID', async () => expect(await errorsOf({ ...base, clientOpId: OP })).not.toContain('clientOpId'));
  it('rejects anything else', async () => expect(await errorsOf({ ...base, clientOpId: 'nope' })).toContain('clientOpId'));
});

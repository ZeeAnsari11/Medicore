import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Types } from 'mongoose';
import { CreatePurchaseDto } from './dto/create-purchase.dto';
import { PurchasesService } from './purchases.service';

// The Mongoose schema decorators can't be evaluated under this jest config; the service is tested with mocked collaborators.
jest.mock('./schemas/purchase.schema', () => ({ Purchase: { name: 'Purchase' } }));
jest.mock('../inventory/schemas/batch.schema', () => ({ Batch: { name: 'Batch' } }));
jest.mock('../inventory/schemas/stock-movement.schema', () => ({ StockMovement: { name: 'StockMovement' } }));
jest.mock('../products/schemas/product.schema', () => ({ Product: { name: 'Product' } }));
jest.mock('../products/schemas/product-price-history.schema', () => ({ ProductPriceHistory: { name: 'ProductPriceHistory' } }));
jest.mock('../vendors/schemas/vendor.schema', () => ({ Vendor: { name: 'Vendor' } }));
jest.mock('../vendors/schemas/vendor-product.schema', () => ({ VendorProduct: { name: 'VendorProduct' } }));
jest.mock('../branches/schemas/branch.schema', () => ({ Branch: { name: 'Branch' } }));
jest.mock('../users/schemas/user.schema', () => ({ User: { name: 'User' } }));
jest.mock('../../common/sequence/sequence.service', () => ({ SequenceService: class {} }));
jest.mock('../../common/invoices/invoice-lock.service', () => ({ InvoiceLockService: class {} }));
jest.mock('../../common/invoices/invoice-audit.service', () => ({ InvoiceAuditService: class {} }));
jest.mock('../../common/pdf/document-pdf.service', () => ({ DocumentPdfService: class {} }));
jest.mock('../tenants/tenants.service', () => ({ TenantsService: class {} }));
jest.mock('../accounting/accounting-posting.service', () => ({ AccountingPostingService: class {} }));
jest.mock('../accounting/payments.service', () => ({ PaymentsService: class {} }));
jest.mock('../accounting/party-balance.service', () => ({ PartyBalanceService: class {} }));
jest.mock('../accounting/returns.service', () => ({ ReturnsService: class {} }));

const tenantId = new Types.ObjectId().toString();
const OP = '0190a0a0-0000-7000-8000-000000000001';
const dto = (extra: Record<string, unknown> = {}) => Object.assign(new CreatePurchaseDto(), { vendorId: 'v1', items: [], ...extra });

/** The service with only what createPurchase touches before its transaction. */
const build = (found: unknown, startSession: jest.Mock) => {
  const service = Object.create(PurchasesService.prototype) as any;
  const chain = (value: unknown) => ({ populate: () => ({ populate: () => Promise.resolve(value) }) });
  service.purchaseModel = { findOne: jest.fn().mockReturnValueOnce(chain(found)).mockReturnValue(chain(found)) };
  service.connection = { startSession };
  service.toPurchaseResponse = jest.fn().mockReturnValue({ id: 'p1', purchaseNumber: 'PO-0001' });
  return service;
};

describe('PurchasesService.createPurchase replay (clientOpId)', () => {
  it('a replay returns the purchase already received and receives no stock', async () => {
    const startSession = jest.fn();
    const service = build({ _id: 'p1' }, startSession);
    const out = await service.createPurchase(tenantId, new Types.ObjectId().toString(), 'u1', dto({ clientOpId: OP }));
    expect(out).toMatchObject({ id: 'p1', purchaseNumber: 'PO-0001', priceChanges: [] });
    expect(service.purchaseModel.findOne).toHaveBeenCalledWith({ tenantId: new Types.ObjectId(tenantId), clientOpId: OP });
    expect(startSession).not.toHaveBeenCalled();
  });

  it('without clientOpId it never looks for a replay (the web app is unchanged)', async () => {
    const startSession = jest.fn().mockRejectedValue(new Error('stop here'));
    const service = build({ _id: 'p1' }, startSession);
    await expect(service.createPurchase(tenantId, new Types.ObjectId().toString(), 'u1', dto())).rejects.toThrow('stop here');
    expect(service.purchaseModel.findOne).not.toHaveBeenCalled();
  });

  it('a concurrent duplicate that loses the unique index returns the winner, not an error', async () => {
    const session = { withTransaction: jest.fn().mockRejectedValue({ code: 11000, keyPattern: { tenantId: 1, clientOpId: 1 } }), endSession: jest.fn() };
    const service = build(null, jest.fn().mockResolvedValue(session));
    // First look (before the transaction) finds nothing; the second (after losing the race) finds the winner.
    const chain = (value: unknown) => ({ populate: () => ({ populate: () => Promise.resolve(value) }) });
    service.purchaseModel.findOne = jest.fn().mockReturnValueOnce(chain(null)).mockReturnValueOnce(chain({ _id: 'winner' }));
    const out = await service.createPurchase(tenantId, new Types.ObjectId().toString(), 'u1', dto({ clientOpId: OP }));
    expect(out).toMatchObject({ id: 'p1' });
    expect(session.endSession).toHaveBeenCalled();
  });

  it('a duplicate on any other index is still an error', async () => {
    const session = { withTransaction: jest.fn().mockRejectedValue({ code: 11000, keyPattern: { tenantId: 1, branchId: 1, purchaseNumber: 1 } }), endSession: jest.fn() };
    const service = build(null, jest.fn().mockResolvedValue(session));
    await expect(service.createPurchase(tenantId, new Types.ObjectId().toString(), 'u1', dto({ clientOpId: OP }))).rejects.toMatchObject({ code: 11000 });
  });
});

describe('CreatePurchaseDto.clientOpId', () => {
  const base = { vendorId: '507f1f77bcf86cd799439011', items: [{ productId: '507f1f77bcf86cd799439012', batchNumber: 'B1', expiryDate: '2030-01-01', quantity: 1, purchasePrice: 10, sellingPrice: 10 }] };
  const errorsOf = async (body: object) => (await validate(plainToInstance(CreatePurchaseDto, body))).map((e) => e.property);

  it('is optional', async () => expect(await errorsOf(base)).not.toContain('clientOpId'));
  it('accepts a UUID', async () => expect(await errorsOf({ ...base, clientOpId: OP })).not.toContain('clientOpId'));
  it('rejects anything else', async () => expect(await errorsOf({ ...base, clientOpId: 'not-a-uuid' })).toContain('clientOpId'));
});

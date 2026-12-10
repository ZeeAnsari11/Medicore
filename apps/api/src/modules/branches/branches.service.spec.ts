import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { BranchesService } from './branches.service';

const service = () => new BranchesService({} as never, {} as never, {} as never);

/** A branch document as the service sees it: `save` hands itself back and `toObject` is the stored record. */
const branchDoc = (stored: Record<string, unknown> = {}) => {
  const doc: any = {
    ...stored,
    save: jest.fn(async () => doc),
    toObject: () => ({
      _id: new Types.ObjectId(),
      tenantId: new Types.ObjectId(),
      name: 'Main',
      code: 'MAIN',
      isMain: true,
      isActive: true,
      ...stored,
    }),
  };
  return doc;
};

describe('BranchesService expiry configuration', () => {
  it('saves the switch and the days on the branch', async () => {
    const svc = service();
    const doc = branchDoc();
    jest.spyOn(svc, 'findById').mockResolvedValue(doc);

    await svc.setExpiryConfig('t1', 'b1', true, 45);

    expect(doc.expiryAlertEnabled).toBe(true);
    expect(doc.expiryAlertDays).toBe(45);
    expect(doc.save).toHaveBeenCalled();
  });

  it('can be switched off, keeping the days', async () => {
    const svc = service();
    const doc = branchDoc();
    jest.spyOn(svc, 'findById').mockResolvedValue(doc);

    await svc.setExpiryConfig('t1', 'b1', false, 30);

    expect(doc.expiryAlertEnabled).toBe(false);
    expect(doc.expiryAlertDays).toBe(30);
  });

  it('is not found for a branch that is not the tenant\'s', async () => {
    const svc = service();
    jest.spyOn(svc, 'findById').mockResolvedValue(null);

    await expect(svc.setExpiryConfig('t1', 'missing', true, 30)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('is on with 30 days for a branch saved before the setting existed', () => {
    const response = service().toBranchResponse(branchDoc());

    expect(response.expiryAlertEnabled).toBe(true);
    expect(response.expiryAlertDays).toBe(30);
  });

  it('reports the branch\'s own values once set', () => {
    const response = service().toBranchResponse(branchDoc({ expiryAlertEnabled: false, expiryAlertDays: 60 }));

    expect(response.expiryAlertEnabled).toBe(false);
    expect(response.expiryAlertDays).toBe(60);
  });
});

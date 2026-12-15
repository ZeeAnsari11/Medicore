import { escapeRegex } from '../../common/utils/escape-regex';
import { ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Customer, CustomerDocument } from './schemas/customer.schema';
import { Sale, SaleDocument } from '../sales/schemas/sale.schema';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { PartyBalanceService } from '../accounting/party-balance.service';
import { SequenceService } from '../../common/sequence/sequence.service';
import { LocationsService } from '../locations/locations.service';
import type { Customer as CustomerType } from '@medicore/shared-types';

@Injectable()
export class CustomersService extends TenantScopedRepository<CustomerDocument> implements OnModuleInit {
  private readonly logger = new Logger(CustomersService.name);

  constructor(
    @InjectModel(Customer.name) private readonly customerModel: Model<CustomerDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectModel(Sale.name) private readonly saleModel: Model<SaleDocument>,
    private readonly partyBalanceService: PartyBalanceService,
    private readonly locations: LocationsService,
    private readonly sequence: SequenceService,
  ) {
    super(customerModel);
  }

  /**
   * "Show previous balance on customer invoice" is on by default. A branch that has never had the switch set starts with it on
   * for every one of its customers; once the branch has a value (set here or from Configurations) this never touches it again.
   */
  async onModuleInit() {
    try {
      const branches = this.branchModel.collection;
      const unset = await branches.find({ showPreviousBalance: { $exists: false } }, { projection: { _id: 1, tenantId: 1 } }).toArray();
      for (const b of unset) {
        await this.customerModel.collection.updateMany(
          { tenantId: b.tenantId, branchId: b._id, deletedAt: null },
          { $set: { showOutstandingOnInvoice: true } },
        );
        await branches.updateOne({ _id: b._id }, { $set: { showPreviousBalance: true } });
      }
    } catch (error) {
      this.logger.warn(`Could not apply the default for "Show previous balance on invoice": ${(error as Error).message}`);
    }
  }

  async createCustomer(tenantId: string, dto: CreateCustomerDto) {
    // A replay of an already-applied request (offline PWA) returns the existing customer.
    if (dto.clientOpId) {
      const existing = await this.customerModel.findOne({ clientOpId: dto.clientOpId });
      if (existing) return existing;
    }
    try {
      const customer = new this.customerModel({
        tenantId: new Types.ObjectId(tenantId),
        ...dto,
        code: dto.code?.trim() || undefined,
        branchId: new Types.ObjectId(dto.branchId),
        // A new customer follows the branch's "Show previous balance on customer invoice" switch (on by default).
        showOutstandingOnInvoice: dto.showOutstandingOnInvoice ?? (await this.branchShowsPreviousBalance(tenantId, dto.branchId as string)),
        // ...and the branch's "Show Remarks on Sales Invoice" switch (on by default).
        showRemarksOnInvoice: dto.showRemarksOnInvoice ?? (await this.branchShowsRemarks(tenantId, dto.branchId as string)),
        totalDue: 0,
      });
      // Checked first (branch, fields) so a refused customer leaves nothing behind in the lists.
      await customer.validate();
      // The city and territory are saved as they are spelled in the branch's lists (added there when new).
      Object.assign(customer, await this.locations.ensure(tenantId, dto.branchId as string, dto.city, dto.territory));
      // Numbered only once the customer is known to be valid, so a refused one leaves no gap.
      customer.customerSeq = await this.sequence.next(tenantId, null, 'customer');
      return await customer.save();
    } catch (err) {
      // Two concurrent copies of the same request: the loser returns the winner's customer.
      const e = err as { code?: number; keyPattern?: Record<string, unknown> };
      if (e.code === 11000 && dto.clientOpId && e.keyPattern && 'clientOpId' in e.keyPattern) {
        const winner = await this.customerModel.findOne({ clientOpId: dto.clientOpId });
        if (winner) return winner;
      }
      throw this.duplicateCode(err);
    }
  }

  /** A second customer with the same code is a 409, not a raw duplicate-key 500. */
  private duplicateCode(err: unknown): unknown {
    return (err as { code?: number }).code === 11000
      ? new ConflictException('Another customer already uses this code')
      : err;
  }

  async listForTenant(tenantId: string, search?: string) {
    const filter: Record<string, unknown> = {
      tenantId: new Types.ObjectId(tenantId),
      deletedAt: null,
    };
    if (search) {
      filter.$or = [
        { name: { $regex: escapeRegex(search), $options: 'i' } },
        { phone: { $regex: escapeRegex(search), $options: 'i' } },
      ];
    }
    return this.customerModel.find(filter).sort({ name: 1 });
  }

  /** Configurations page: is "show outstanding balance on invoice" on for every customer of the branch? */
  async invoiceBalanceConfig(tenantId: string, branchId: string) {
    const filter = { tenantId: new Types.ObjectId(tenantId), branchId: new Types.ObjectId(branchId), deletedAt: null };
    const [total, enabled] = await Promise.all([
      this.customerModel.countDocuments(filter),
      this.customerModel.countDocuments({ ...filter, showOutstandingOnInvoice: true }),
    ]);
    return { total, enabled, allEnabled: total > 0 && enabled === total, branchEnabled: await this.branchShowsPreviousBalance(tenantId, branchId) };
  }

  /** The branch's switch (Configurations > Show previous balance on customer invoice). */
  private async branchShowsPreviousBalance(tenantId: string, branchId: string): Promise<boolean> {
    const branch = await this.branchModel.findOne({ _id: branchId, tenantId: new Types.ObjectId(tenantId) }).select('showPreviousBalance');
    return branch ? branch.showPreviousBalance !== false : false;
  }

  /** Configurations page: is "Show Remarks on Sales Invoice" on for every customer of the branch? (A customer with no value counts as on.) */
  async invoiceRemarksConfig(tenantId: string, branchId: string) {
    const filter = { tenantId: new Types.ObjectId(tenantId), branchId: new Types.ObjectId(branchId), deletedAt: null };
    const [total, enabled] = await Promise.all([
      this.customerModel.countDocuments(filter),
      this.customerModel.countDocuments({ ...filter, showRemarksOnInvoice: { $ne: false } }),
    ]);
    return { total, enabled, allEnabled: total > 0 && enabled === total, branchEnabled: await this.branchShowsRemarks(tenantId, branchId) };
  }

  private async branchShowsRemarks(tenantId: string, branchId: string): Promise<boolean> {
    const branch = await this.branchModel.findOne({ _id: branchId, tenantId: new Types.ObjectId(tenantId) }).select('showInvoiceRemarks');
    return branch ? branch.showInvoiceRemarks !== false : true;
  }

  /** Switches "Show Remarks on Sales Invoice" on or off for the branch and every customer of it. */
  async setInvoiceRemarksForBranch(tenantId: string, branchId: string, enabled: boolean) {
    await this.branchModel.updateOne({ _id: branchId, tenantId: new Types.ObjectId(tenantId) }, { $set: { showInvoiceRemarks: enabled } });
    await this.customerModel.updateMany(
      { tenantId: new Types.ObjectId(tenantId), branchId: new Types.ObjectId(branchId), deletedAt: null },
      { $set: { showRemarksOnInvoice: enabled } },
    );
    return this.invoiceRemarksConfig(tenantId, branchId);
  }

  /** Switches "show outstanding balance on invoice" on or off for every customer of the branch. */
  async setInvoiceBalanceForBranch(tenantId: string, branchId: string, enabled: boolean) {
    await this.branchModel.updateOne({ _id: branchId, tenantId: new Types.ObjectId(tenantId) }, { $set: { showPreviousBalance: enabled } });
    await this.customerModel.updateMany(
      { tenantId: new Types.ObjectId(tenantId), branchId: new Types.ObjectId(branchId), deletedAt: null },
      { $set: { showOutstandingOnInvoice: enabled } },
    );
    return this.invoiceBalanceConfig(tenantId, branchId);
  }

  async updateCustomer(tenantId: string, id: string, dto: UpdateCustomerDto) {
    const customer = await this.customerModel.findOne({
      _id: id,
      tenantId: new Types.ObjectId(tenantId),
      deletedAt: null,
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    if (customer.isWalkIn) throw new ConflictException('The walk-in customer cannot be changed');

    // The DTO instance declares every field (undefined when absent from the body): apply only what was sent.
    Object.assign(
      customer,
      Object.fromEntries(Object.entries(dto).filter(([, value]) => value !== undefined)),
    );
    // Changing the city or territory keeps the lists in step; a territory is only registered when one was sent.
    const city = dto.city ?? customer.city;
    if ((dto.city !== undefined || dto.territory !== undefined) && city?.trim()) {
      const place = await this.locations.ensure(tenantId, String(customer.branchId), city, dto.territory);
      customer.city = place.city;
      if (place.territory !== undefined) customer.territory = place.territory;
    }
    // An emptied code is cleared (a blank string would still collide in the unique index).
    if (dto.code !== undefined && !dto.code.trim()) customer.set('code', undefined);
    try {
      return await customer.save();
    } catch (err) {
      throw this.duplicateCode(err);
    }
  }

  async deleteCustomer(tenantId: string, id: string) {
    const customer = await this.customerModel.findOne({
      _id: id,
      tenantId: new Types.ObjectId(tenantId),
      deletedAt: null,
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    if (customer.isWalkIn) throw new ConflictException('The walk-in customer cannot be removed');

    // Ledger-derived — never customer.totalDue (deprecated, not a source of truth).
    const balance = await this.partyBalanceService.getCustomerBalance(tenantId, id);
    if (balance > 0.01) {
      throw new ConflictException('This customer has an outstanding balance and cannot be removed');
    }

    customer.deletedAt = new Date();
    await customer.save();
  }

  toCustomerResponse(
    customer: CustomerDocument,
    outstandingBalance?: number,
    totals?: { sold: number; received: number; lastSale?: string },
  ): CustomerType {
    const obj = customer.toObject() as any;
    return {
      id: obj._id.toString(),
      tenantId: obj.tenantId.toString(),
      branchId: obj.branchId?.toString(),
      name: obj.name,
      phone: obj.phone,
      address: obj.address,
      code: obj.code,
      ntn: obj.ntn,
      licenseNumber: obj.licenseNumber || undefined,
      licenseExpiry: obj.licenseExpiry ? new Date(obj.licenseExpiry).toISOString().slice(0, 10) : undefined,
      customerNumber: obj.customerSeq,
      territory: obj.territory,
      city: obj.city,
      isDealer: obj.isDealer,
      showOutstandingOnInvoice: obj.showOutstandingOnInvoice ?? false,
      showRemarksOnInvoice: obj.showRemarksOnInvoice ?? true,
      totalDue: obj.totalDue,
      isWalkIn: obj.isWalkIn || undefined,
      outstandingBalance,
      totalSold: totals?.sold,
      totalReceived: totals?.received,
      lastSaleNumber: totals?.lastSale,
      deletedAt: obj.deletedAt ? obj.deletedAt.toISOString() : null,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }

  /** Sold and received per customer over the confirmed sales (list view boxes). */
  async saleTotals(tenantId: string, asOf?: Date): Promise<Record<string, { sold: number; received: number; lastSale?: string }>> {
    const rows = await this.saleModel.aggregate<{ _id: Types.ObjectId; sold: number; received: number; lastSale?: string }>([
      { $match: { tenantId: new Types.ObjectId(tenantId), status: { $ne: 'PENDING' }, deletedAt: null, customerId: { $ne: null }, ...(asOf ? { saleDate: { $lte: asOf } } : {}) } },
      { $sort: { saleDate: 1, createdAt: 1 } },
      { $group: { _id: '$customerId', sold: { $sum: '$grandTotal' }, received: { $sum: '$amountPaid' }, lastSale: { $last: '$invoiceNumber' } } },
    ]);
    return Object.fromEntries(rows.map((r) => [r._id.toString(), { sold: r.sold, received: r.received, lastSale: r.lastSale || undefined }]));
  }

  /** Ledger-derived — the only correct source for every customer's outstanding balance in bulk (list views). */
  async getAllBalances(tenantId: string, asOf?: Date): Promise<Record<string, number>> {
    return this.partyBalanceService.getAllCustomerBalances(tenantId, asOf);
  }
}

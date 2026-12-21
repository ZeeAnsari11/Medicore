import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Branch, BranchDocument } from './schemas/branch.schema';
import { Customer, CustomerDocument } from '../customers/schemas/customer.schema';
import { ensureWalkInCustomer } from '../customers/walk-in-customer';
import { TenantScopedRepository } from '../../common/database/tenant-scoped.repository';
import { UsersService } from '../users/users.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import type { Branch as BranchType } from '@medicore/shared-types';

/** Collections that hold branch-owned data; a branch with rows in any of them cannot be deleted. */
const BRANCH_DATA_COLLECTIONS = [
  'sales', 'purchases', 'batches', 'stock_movements', 'customers', 'vendors', 'payments', 'expenses',
  'journal_entries', 'sale_returns', 'purchase_returns', 'cash_receipts', 'cash_payments', 'stock_transfers',
];

@Injectable()
export class BranchesService extends TenantScopedRepository<BranchDocument> {
  constructor(
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectModel(Customer.name) private readonly customerModel: Model<CustomerDocument>,
    private readonly usersService: UsersService,
  ) {
    super(branchModel);
  }

  async createBranch(tenantId: string, dto: CreateBranchDto) {
    const existing = await this.branchModel.findOne({
      tenantId: new Types.ObjectId(tenantId),
      code: dto.code.toUpperCase(),
    });

    if (existing) {
      throw new ConflictException(`A branch with code "${dto.code}" already exists`);
    }

    if (dto.isMain) {
      await this.unsetExistingMain(tenantId);
    }

    const branch = await this.branchModel.create({
      tenantId: new Types.ObjectId(tenantId),
      name: dto.name,
      code: dto.code.toUpperCase(),
      address: dto.address,
      phone: dto.phone,
      email: dto.email,
      licenseNumber: dto.licenseNumber,
      isMain: dto.isMain ?? false,
      isActive: true,
    });
    // Every branch starts with its walk-in customer, so a sale with no named customer still has someone on the ledger.
    await ensureWalkInCustomer(this.customerModel, tenantId, branch.id);
    return branch;
  }

  async listForTenant(tenantId: string) {
    return this.branchModel.find({ tenantId: new Types.ObjectId(tenantId) }).sort({ name: 1 });
  }

  async updateBranch(tenantId: string, id: string, dto: UpdateBranchDto) {
    const branch = await this.findById(tenantId, id);

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    if (dto.code !== undefined) {
      const existing = await this.branchModel.findOne({
        tenantId: new Types.ObjectId(tenantId),
        code: dto.code.toUpperCase(),
        _id: { $ne: new Types.ObjectId(id) },
      });

      if (existing) {
        throw new ConflictException(`A branch with code "${dto.code}" already exists`);
      }

      branch.code = dto.code.toUpperCase();
    }

    if (dto.name !== undefined) branch.name = dto.name;
    if (dto.address !== undefined) branch.address = dto.address;
    if (dto.phone !== undefined) branch.phone = dto.phone;
    if (dto.email !== undefined) branch.email = dto.email;
    if (dto.licenseNumber !== undefined) branch.licenseNumber = dto.licenseNumber;

    if (dto.isMain !== undefined) {
      if (dto.isMain) {
        await this.unsetExistingMain(tenantId, id);
      }
      branch.isMain = dto.isMain;
    }

    return branch.save();
  }

  /** Configurations > Calculate CP / TP on %: switched on/off and the percentage, for this branch. */
  async setCpConfig(tenantId: string, id: string, enabled: boolean, percent: number) {
    const branch = await this.findById(tenantId, id);
    if (!branch) throw new NotFoundException('Branch not found');
    branch.cpPercentEnabled = enabled;
    branch.cpPercent = percent;
    return branch.save();
  }

  /** Configurations > Expiring in X days: switched on/off and the number of days, for this branch. */
  async setExpiryConfig(tenantId: string, id: string, enabled: boolean, days: number) {
    const branch = await this.findById(tenantId, id);
    if (!branch) throw new NotFoundException('Branch not found');
    branch.expiryAlertEnabled = enabled;
    branch.expiryAlertDays = days;
    return branch.save();
  }

  async setVendorPaymentMode(tenantId: string, id: string, mode: 'INVOICE_WISE' | 'LUMP_SUM') {
    const branch = await this.findById(tenantId, id);
    if (!branch) throw new NotFoundException('Branch not found');
    branch.vendorPaymentMode = mode;
    return branch.save();
  }

  async setSaleRateMode(tenantId: string, id: string, mode: 'HIGHEST_TP' | 'BATCH_WISE') {
    const branch = await this.findById(tenantId, id);
    if (!branch) throw new NotFoundException('Branch not found');
    branch.saleRateMode = mode;
    return branch.save();
  }

  /** Notes and stamp wording. Only what was sent changes; an empty string clears it. */
  async setInvoiceNotes(tenantId: string, id: string, dto: { invoiceNotes?: string; invoiceRemarks?: string; invoiceNotes2?: string; stampTitle?: string; stampName?: string }) {
    const branch = await this.findById(tenantId, id);
    if (!branch) throw new NotFoundException('Branch not found');
    if (dto.invoiceNotes !== undefined) branch.invoiceNotes = dto.invoiceNotes;
    if (dto.invoiceRemarks !== undefined) branch.invoiceRemarks = dto.invoiceRemarks;
    if (dto.invoiceNotes2 !== undefined) branch.invoiceNotes2 = dto.invoiceNotes2;
    if (dto.stampTitle !== undefined) branch.stampTitle = dto.stampTitle;
    if (dto.stampName !== undefined) branch.stampName = dto.stampName;
    return branch.save();
  }

  async setStampImage(tenantId: string, id: string, dataUrl: string | null) {
    const branch = await this.findById(tenantId, id);
    if (!branch) throw new NotFoundException('Branch not found');
    if (dataUrl === null) {
      branch.stampImage = undefined;
      branch.stampImageType = undefined;
    } else {
      const [, type, base64] = /^data:(image\/(?:jpeg|png));base64,(.+)$/.exec(dataUrl)!;
      branch.stampImage = Buffer.from(base64, 'base64');
      branch.stampImageType = type;
    }
    return branch.save();
  }

  /** The scan as a data URL for the Configurations preview; null when none is uploaded. */
  async getStampDataUrl(tenantId: string, id: string): Promise<string | null> {
    const branch = await this.branchModel.findOne({ _id: id, tenantId: new Types.ObjectId(tenantId) }).select('+stampImage');
    if (!branch) throw new NotFoundException('Branch not found');
    return branch.stampImage && branch.stampImageType ? `data:${branch.stampImageType};base64,${branch.stampImage.toString('base64')}` : null;
  }

  async setStatus(tenantId: string, id: string, isActive: boolean) {
    const branch = await this.findById(tenantId, id);

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    if (branch.isMain && !isActive) {
      throw new ConflictException('The main branch cannot be deactivated');
    }

    branch.isActive = isActive;
    return branch.save();
  }

  async deleteBranch(tenantId: string, id: string) {
    const branch = await this.findById(tenantId, id);

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    if (branch.isMain) {
      throw new ConflictException('The main branch cannot be deleted');
    }

    const usageCount = await this.usersService.countByBranchId(tenantId, id);

    if (usageCount > 0) {
      throw new ConflictException(
        `This branch is assigned to ${usageCount} user(s). Please reassign them first.`,
      );
    }

    // A branch with any data keeps it: deactivate it instead (readable, no new documents).
    const [tenant, branchOid] = [new Types.ObjectId(tenantId), new Types.ObjectId(id)];
    for (const collection of BRANCH_DATA_COLLECTIONS) {
      // The branch's own walk-in customer does not count as data: it goes with the branch.
      const count = await this.branchModel.db
        .collection(collection)
        .countDocuments({ tenantId: tenant, branchId: branchOid, ...(collection === 'customers' ? { isWalkIn: { $ne: true } } : {}) });
      if (count > 0) {
        throw new ConflictException(`This branch has ${collection.replace('_', ' ')} on record. Deactivate it instead of deleting.`);
      }
    }

    await this.customerModel.deleteMany({ tenantId: tenant, branchId: branchOid, isWalkIn: true });
    await this.deleteById(tenantId, id);
  }

  private async unsetExistingMain(tenantId: string, excludeId?: string) {
    await this.branchModel.updateMany(
      {
        tenantId: new Types.ObjectId(tenantId),
        isMain: true,
        ...(excludeId ? { _id: { $ne: new Types.ObjectId(excludeId) } } : {}),
      },
      { $set: { isMain: false } },
    );
  }

  toBranchResponse(branch: BranchDocument): BranchType {
    const obj = branch.toObject() as any;
    return {
      id: obj._id.toString(),
      tenantId: obj.tenantId.toString(),
      name: obj.name,
      code: obj.code,
      address: obj.address,
      phone: obj.phone,
      saleRateMode: obj.saleRateMode ?? 'HIGHEST_TP',
      email: obj.email,
      licenseNumber: obj.licenseNumber,
      isMain: obj.isMain,
      isActive: obj.isActive,
      showPreviousBalance: obj.showPreviousBalance ?? true,
      showInvoiceRemarks: obj.showInvoiceRemarks ?? true,
      vendorPaymentMode: obj.vendorPaymentMode ?? 'INVOICE_WISE',
      invoiceNotes: obj.invoiceNotes,
      invoiceRemarks: obj.invoiceRemarks,
      invoiceNotes2: obj.invoiceNotes2,
      stampTitle: obj.stampTitle,
      stampName: obj.stampName,
      hasStampImage: !!obj.stampImageType,
      cpPercentEnabled: obj.cpPercentEnabled ?? true,
      cpPercent: obj.cpPercent ?? 15,
      expiryAlertEnabled: obj.expiryAlertEnabled ?? true,
      expiryAlertDays: obj.expiryAlertDays ?? 30,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }
}

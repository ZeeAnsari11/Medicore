import { CacheService } from '../../common/cache/cache.service';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type {
  AuthenticatedUser,
  BranchLicense as BranchLicenseType,
  BranchLicenseWithDetails,
  LicenseState,
  LicenseStatus,
} from '@medicore/shared-types';
import { TenantRole } from '@medicore/shared-types';
import { Branch, BranchDocument } from '../branches/schemas/branch.schema';
import { Tenant, TenantDocument } from '../tenants/schemas/tenant.schema';
import { BranchLicense, BranchLicenseDocument } from './schemas/branch-license.schema';
import { UpdateBranchLicenseDto } from './dto/update-branch-license.dto';
import { RenewBranchLicenseDto } from './dto/renew-branch-license.dto';

const DAY_MS = 86_400_000;
/** A branch with no license yet (every existing branch, and each new one) gets this free first period. */
export const FIRST_PERIOD_DAYS = 30;

/** Adds calendar months (31 Jan + 1 month = end of Feb, not 3 Mar). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

export function licenseState(l: { validUntil: Date; graceDays: number; isSuspended: boolean }, now = new Date()): LicenseState {
  if (l.isSuspended) return 'SUSPENDED';
  if (now.getTime() <= l.validUntil.getTime()) return 'ACTIVE';
  if (now.getTime() <= l.validUntil.getTime() + l.graceDays * DAY_MS) return 'GRACE';
  return 'EXPIRED';
}

@Injectable()
export class LicensesService {
  constructor(
    @InjectModel(BranchLicense.name) private readonly licenseModel: Model<BranchLicenseDocument>,
    @InjectModel(Branch.name) private readonly branchModel: Model<BranchDocument>,
    @InjectModel(Tenant.name) private readonly tenantModel: Model<TenantDocument>,
    private readonly cache: CacheService,
  ) {}

  /** The branch's license, started on first use so no existing branch is locked out the day licensing ships. */
  async getOrCreate(tenantId: string, branchId: string): Promise<BranchLicenseDocument> {
    const filter = { tenantId: new Types.ObjectId(tenantId), branch: new Types.ObjectId(branchId) };
    const existing = await this.licenseModel.findOne(filter);
    if (existing) return existing;
    try {
      return await this.licenseModel.create({
        ...filter,
        monthlyPrice: 0,
        validUntil: new Date(Date.now() + FIRST_PERIOD_DAYS * DAY_MS),
      });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return (await this.licenseModel.findOne(filter))!; // created by a parallel request
      throw e;
    }
  }

  /** Throws a 403 (code LICENSE_EXPIRED) when the branch may not be used any more. */
  async assertUsable(tenantId: string, branchId: string): Promise<void> {
    // The state is looked up once every 20 seconds per branch (update/renew clear it at once).
    const state = await this.cache.wrap<LicenseState>(`lic:${branchId}`, 20, async () =>
      licenseState(await this.getOrCreate(tenantId, branchId)),
    );
    if (state === 'ACTIVE' || state === 'GRACE') return;
    throw new ForbiddenException({
      statusCode: 403,
      code: 'LICENSE_EXPIRED',
      error: 'Forbidden',
      message:
        state === 'SUSPENDED'
          ? 'This branch has been suspended. Please contact support to restore access.'
          : 'The license of this branch has expired. Please renew it to continue.',
    });
  }

  toResponse(l: BranchLicenseDocument, now = new Date()): BranchLicenseType {
    return {
      id: l.id,
      tenantId: l.tenantId.toString(),
      branchId: l.branch.toString(),
      monthlyPrice: l.monthlyPrice,
      validUntil: l.validUntil.toISOString(),
      graceDays: l.graceDays,
      isSuspended: l.isSuspended,
      notes: l.notes,
      state: licenseState(l, now),
      daysLeft: Math.ceil((l.validUntil.getTime() - now.getTime()) / DAY_MS),
      blockedAt: new Date(l.validUntil.getTime() + l.graceDays * DAY_MS).toISOString(),
      payments: [...l.payments]
        .sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime())
        .map((p) => ({ amount: p.amount, months: p.months, method: p.method, reference: p.reference, paidAt: p.paidAt.toISOString(), validUntil: p.validUntil.toISOString() })),
    };
  }

  /** For the warning banner: a branch user sees their branch, an admin sees every branch of the organization. */
  async statusFor(user: AuthenticatedUser): Promise<LicenseStatus[]> {
    const admin = user.tenantRole === TenantRole.TENANT_SUPER_ADMIN || !!user.systemRole;
    const branches = await this.branchModel.find(
      admin ? { tenantId: new Types.ObjectId(user.tenantId), isActive: true } : { _id: user.branchId },
    );
    const out: LicenseStatus[] = [];
    for (const b of branches) {
      const r = this.toResponse(await this.getOrCreate(user.tenantId, b.id));
      out.push({ branchId: b.id, branchName: b.name, state: r.state, validUntil: r.validUntil, daysLeft: r.daysLeft, blockedAt: r.blockedAt });
    }
    return out;
  }

  /** Platform owner: every branch of every organization with its license. */
  async listAll(): Promise<BranchLicenseWithDetails[]> {
    const [branches, tenants] = await Promise.all([this.branchModel.find(), this.tenantModel.find()]);
    const tenantName = new Map(tenants.map((t) => [t.id, t.name]));
    const out: BranchLicenseWithDetails[] = [];
    for (const b of branches) {
      if (!tenantName.has(b.tenantId.toString())) continue;
      const license = await this.getOrCreate(b.tenantId.toString(), b.id);
      out.push({ ...this.toResponse(license), tenantName: tenantName.get(b.tenantId.toString())!, branchName: b.name, branchCode: b.code });
    }
    return out.sort((a, b) => a.tenantName.localeCompare(b.tenantName) || a.branchName.localeCompare(b.branchName));
  }

  private async forBranch(branchId: string): Promise<BranchLicenseDocument> {
    const branch = await this.branchModel.findById(branchId);
    if (!branch) throw new NotFoundException('Branch not found');
    return this.getOrCreate(branch.tenantId.toString(), branch.id);
  }

  async update(branchId: string, dto: UpdateBranchLicenseDto): Promise<BranchLicenseDocument> {
    const license = await this.forBranch(branchId);
    if (dto.monthlyPrice !== undefined) license.monthlyPrice = dto.monthlyPrice;
    if (dto.graceDays !== undefined) license.graceDays = dto.graceDays;
    if (dto.isSuspended !== undefined) license.isSuspended = dto.isSuspended;
    if (dto.notes !== undefined) license.notes = dto.notes;
    if (dto.validUntil !== undefined) license.validUntil = new Date(dto.validUntil);
    const saved = await license.save();
    await this.cache.del(`lic:${branchId}`);
    return saved;
  }

  /** Adds `months` from the current end date (early renewals lose nothing), or from now once the license has lapsed. */
  async renew(branchId: string, dto: RenewBranchLicenseDto): Promise<BranchLicenseDocument> {
    const license = await this.forBranch(branchId);
    const months = dto.months ?? 1;
    const now = new Date();
    const base = license.validUntil.getTime() > now.getTime() ? license.validUntil : now;
    license.validUntil = addMonths(base, months);
    license.isSuspended = false;
    license.payments.push({
      amount: dto.amount ?? license.monthlyPrice * months,
      months,
      method: dto.method,
      reference: dto.reference,
      paidAt: now,
      validUntil: license.validUntil,
    });
    const saved = await license.save();
    await this.cache.del(`lic:${branchId}`);
    return saved;
  }
}

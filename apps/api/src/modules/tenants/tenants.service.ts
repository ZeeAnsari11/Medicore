import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { Tenant, TenantDocument } from './schemas/tenant.schema';
import { TenantStatus } from '@medicore/shared-types';
import { CacheService } from '../../common/cache/cache.service';
import { PLATFORM_COLLECTIONS, tenantCollections } from '../backup/backup.service';
import type { Tenant as TenantType } from '@medicore/shared-types';

@Injectable()
export class TenantsService {
  constructor(
    @InjectModel(Tenant.name)
    private readonly tenantModel: Model<TenantDocument>,
    private readonly cache: CacheService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async create(name: string): Promise<TenantDocument> {
    const slug = this.slugify(name);
    const existing = await this.tenantModel.findOne({ slug });
    if (existing) {
      throw new ConflictException('A tenant with a similar name already exists');
    }
    return this.tenantModel.create({ name, slug, status: TenantStatus.TRIAL });
  }

  findById(id: string) {
    return this.tenantModel.findById(id);
  }

  async findAll() {
    return this.tenantModel.find().sort({ createdAt: -1 });
  }

  async findBySlug(slug: string) {
    return this.tenantModel.findOne({ slug });
  }

  async createReserved(name: string, slug: string, status: TenantStatus) {
    const existing = await this.tenantModel.findOne({ slug });
    if (existing) {
      return existing;
    }
    return this.tenantModel.create({ name, slug, status });
  }

  async setStatus(id: string, status: TenantStatus) {
    const tenant = await this.tenantModel.findById(id);
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    if (status === TenantStatus.SUSPENDED && tenant.status !== TenantStatus.SUSPENDED) {
      tenant.statusBeforeSuspension = tenant.status;
    } else if (status !== TenantStatus.SUSPENDED) {
      tenant.statusBeforeSuspension = undefined;
    }
    tenant.status = status;
    const saved = await tenant.save();
    await this.cache.del(`tenant:${id}:status`);
    return saved;
  }

  /** Lifts a suspension, restoring the status the tenant had before it (ACTIVE if unknown). */
  async reactivate(id: string) {
    const tenant = await this.tenantModel.findById(id);
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    if (tenant.status === TenantStatus.SUSPENDED) {
      tenant.status = tenant.statusBeforeSuspension ?? TenantStatus.ACTIVE;
      tenant.statusBeforeSuspension = undefined;
    }
    const saved = await tenant.save();
    await this.cache.del(`tenant:${id}:status`);
    return saved;
  }

  /**
   * Hard delete: removes the tenant and every document that belongs to it (all branches, users, invoices, ledgers, the
   * platform's own subscriptions/licences/support log for it). Not recoverable; take a backup first if the data matters.
   * The tenant is suspended first so nobody can keep working while the data goes, and its own record is removed last,
   * so a run that fails part-way can simply be repeated. Any tenant can be deleted, the platform's own included (that
   * removes the platform admin too; the next API start re-creates it from PLATFORM_ADMIN_USERNAME / _PASSWORD).
   */
  async hardDelete(id: string): Promise<Record<string, number>> {
    const tenant = await this.tenantModel.findById(id);
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    const tid = new Types.ObjectId(id);
    await this.connection.collection('tenants').updateOne({ _id: tid }, { $set: { status: TenantStatus.SUSPENDED } });
    await this.cache.del(`tenant:${id}:status`);

    const deleted: Record<string, number> = {};
    for (const name of [...tenantCollections(this.connection), ...PLATFORM_COLLECTIONS]) {
      const result = await this.connection.collection(name).deleteMany({ tenantId: tid });
      deleted[name] = result.deletedCount;
    }
    await this.connection.collection('tenants').deleteOne({ _id: tid });
    await this.cache.del(`tenant:${id}:status`);
    return deleted;
  }

  async update(id: string, name: string) {
    const tenant = await this.tenantModel.findById(id);
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }
    tenant.name = name;
    return tenant.save();
  }

  toTenantResponse(tenant: TenantDocument): TenantType {
    const obj = tenant.toObject() as any;
    return {
      id: obj._id.toString(),
      name: obj.name,
      slug: obj.slug,
      status: obj.status,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }

  private slugify(name: string): string {
    const base = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const suffix = Math.random().toString(36).slice(2, 6);
    return `${base}-${suffix}`;
  }

  /** Sets (or, with null, removes) the company logo from a JPEG/PNG data URL. */
  async setLogo(id: string, dataUrl: string | null) {
    const tenant = await this.tenantModel.findById(id);
    if (!tenant) throw new NotFoundException('Company not found');
    if (dataUrl === null) {
      tenant.logoImage = undefined;
      tenant.logoImageType = undefined;
    } else {
      const [, type, base64] = /^data:(image\/(?:jpeg|png));base64,(.+)$/.exec(dataUrl)!;
      tenant.logoImage = Buffer.from(base64, 'base64');
      tenant.logoImageType = type;
    }
    await tenant.save();
  }

  /** The logo as a data URL for the apps; null when none is uploaded (the Medicore logo shows instead). */
  async getLogoDataUrl(id: string): Promise<string | null> {
    const tenant = await this.tenantModel.findById(id);
    if (!tenant) throw new NotFoundException('Company not found');
    return tenant.logoImage && tenant.logoImageType ? `data:${tenant.logoImageType};base64,${tenant.logoImage.toString('base64')}` : null;
  }
}

import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Branch, BranchSchema } from '../branches/schemas/branch.schema';
import { Tenant, TenantSchema } from '../tenants/schemas/tenant.schema';
import { BranchLicense, BranchLicenseSchema } from './schemas/branch-license.schema';
import { LicensesService } from './licenses.service';
import { LicenseController } from './license.controller';
import { PlatformLicensesController } from './platform-licenses.controller';
import { LicenseGuard } from './license.guard';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: BranchLicense.name, schema: BranchLicenseSchema },
      { name: Branch.name, schema: BranchSchema },
      { name: Tenant.name, schema: TenantSchema },
    ]),
  ],
  providers: [LicensesService, LicenseGuard],
  controllers: [LicenseController, PlatformLicensesController],
  exports: [LicensesService, LicenseGuard],
})
export class LicensesModule {}

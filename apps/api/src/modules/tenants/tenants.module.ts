import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Tenant, TenantSchema } from './schemas/tenant.schema';
import { CompanyLogoController } from './company-logo.controller';
import { TenantsService } from './tenants.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: Tenant.name, schema: TenantSchema }])],
  controllers: [CompanyLogoController],
  providers: [TenantsService],
  exports: [TenantsService],
})
export class TenantsModule {}

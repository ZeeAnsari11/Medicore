import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import type { AuthenticatedUser } from '@medicore/shared-types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { UploadCompanyLogoDto } from './dto/upload-company-logo.dto';
import { TenantsService } from './tenants.service';

/** The one company logo of the whole tenant (every branch). */
@Controller('company-logo')
export class CompanyLogoController {
  constructor(private readonly tenantsService: TenantsService) {}

  /** Any signed-in user may read it: the apps show it in their menu. */
  @Get()
  async get(@CurrentUser() user: AuthenticatedUser) {
    return { dataUrl: await this.tenantsService.getLogoDataUrl(user.tenantId) };
  }

  @RequirePermission('configurations:update')
  @Put()
  async set(@CurrentUser() user: AuthenticatedUser, @Body() dto: UploadCompanyLogoDto) {
    await this.tenantsService.setLogo(user.tenantId, dto.dataUrl);
    return { hasLogo: true };
  }

  @RequirePermission('configurations:update')
  @Delete()
  async remove(@CurrentUser() user: AuthenticatedUser) {
    await this.tenantsService.setLogo(user.tenantId, null);
    return { hasLogo: false };
  }
}

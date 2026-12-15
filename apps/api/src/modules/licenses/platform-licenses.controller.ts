import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CrossTenant } from '../../common/decorators/cross-tenant.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { SystemRole } from '@medicore/shared-types';
import { LicensesService } from './licenses.service';
import { UpdateBranchLicenseDto } from './dto/update-branch-license.dto';
import { RenewBranchLicenseDto } from './dto/renew-branch-license.dto';

/** Platform owner: price, renew, suspend and inspect the license of any branch. */
@CrossTenant()
@Controller('platform/licenses')
export class PlatformLicensesController {
  constructor(private readonly licenses: LicensesService) {}

  @Roles(SystemRole.SUPER_ADMIN)
  @Get()
  list() {
    return this.licenses.listAll();
  }

  @Roles(SystemRole.SUPER_ADMIN)
  @Patch(':branchId')
  async update(@Param('branchId') branchId: string, @Body() dto: UpdateBranchLicenseDto) {
    return this.licenses.toResponse(await this.licenses.update(branchId, dto));
  }

  @Roles(SystemRole.SUPER_ADMIN)
  @Post(':branchId/renew')
  async renew(@Param('branchId') branchId: string, @Body() dto: RenewBranchLicenseDto) {
    return this.licenses.toResponse(await this.licenses.renew(branchId, dto));
  }
}

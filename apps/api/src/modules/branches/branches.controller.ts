import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { BranchesService } from './branches.service';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { UpdateBranchStatusDto } from './dto/update-branch-status.dto';
import { UpdateBranchCpConfigDto } from './dto/update-branch-cp-config.dto';
import { UpdateBranchExpiryConfigDto } from './dto/update-branch-expiry-config.dto';
import { UpdateBranchInvoiceNotesDto } from './dto/update-branch-invoice-notes.dto';
import { UploadBranchStampDto } from './dto/upload-branch-stamp.dto';
import { UpdateBranchPaymentModeDto } from './dto/update-branch-payment-mode.dto';
import { UpdateBranchPaidPurchaseEditDto } from './dto/update-branch-paid-purchase-edit.dto';
import { UpdateBranchSaleRateDto } from './dto/update-branch-sale-rate.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import type { AuthenticatedUser } from '@medicore/shared-types';

@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @RequirePermission('branches:read', 'purchases:create', 'sales:create', 'inventory:adjust', 'inventory:read')
  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    const branches = await this.branchesService.listForTenant(user.tenantId);
    return branches.map((branch) => this.branchesService.toBranchResponse(branch));
  }

  @RequirePermission('branches:create')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateBranchDto) {
    const branch = await this.branchesService.createBranch(user.tenantId, dto);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('branches:update')
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchDto,
  ) {
    const branch = await this.branchesService.updateBranch(user.tenantId, id, dto);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('configurations:update')
  @Patch(':id/cp-config')
  async setCpConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchCpConfigDto,
  ) {
    const branch = await this.branchesService.setCpConfig(user.tenantId, id, dto.enabled, dto.percent);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('configurations:update')
  @Patch(':id/expiry-config')
  async setExpiryConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchExpiryConfigDto,
  ) {
    const branch = await this.branchesService.setExpiryConfig(user.tenantId, id, dto.enabled, dto.days);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('configurations:update')
  @Patch(':id/payment-mode')
  async setPaymentMode(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchPaymentModeDto,
  ) {
    const branch = await this.branchesService.setVendorPaymentMode(user.tenantId, id, dto.mode);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('configurations:update')
  @Patch(':id/paid-purchase-edit')
  async setPaidPurchaseEdit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchPaidPurchaseEditDto,
  ) {
    const branch = await this.branchesService.setPaidPurchaseEdit(user.tenantId, id, dto.enabled);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('configurations:update')
  @Patch(':id/sale-rate')
  async setSaleRate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchSaleRateDto,
  ) {
    const branch = await this.branchesService.setSaleRateMode(user.tenantId, id, dto.mode);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('configurations:update')
  @Patch(':id/invoice-notes')
  async setInvoiceNotes(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchInvoiceNotesDto,
  ) {
    const branch = await this.branchesService.setInvoiceNotes(user.tenantId, id, dto);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('configurations:read')
  @Get(':id/stamp-image')
  async getStamp(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return { dataUrl: await this.branchesService.getStampDataUrl(user.tenantId, id) };
  }

  @RequirePermission('configurations:update')
  @Put(':id/stamp-image')
  async setStamp(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UploadBranchStampDto,
  ) {
    const branch = await this.branchesService.setStampImage(user.tenantId, id, dto.dataUrl);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('configurations:update')
  @Delete(':id/stamp-image')
  async removeStamp(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    const branch = await this.branchesService.setStampImage(user.tenantId, id, null);
    return this.branchesService.toBranchResponse(branch);
  }

  @RequirePermission('branches:update')
  @Patch(':id/status')
  async setStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateBranchStatusDto,
  ) {
    const branch = await this.branchesService.setStatus(user.tenantId, id, dto.isActive);
    return this.branchesService.toBranchResponse(branch);
  }
}

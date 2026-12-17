import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedUser } from '@medicore/shared-types';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { resolveBranchScope } from '../../../common/branch/branch-scope.util';
import { resolveOwnSalesScope } from '../../../common/branch/order-booker-scope.util';
import { PermissionResolverService } from '../../roles/permission-resolver.service';
import { ClaimBonusService } from '../claim-bonus/claim-bonus.service';
import { ClaimDiscountService } from './claim-discount.service';
import { ClaimDiscountExportQueryDto, ClaimDiscountQueryDto, CreateDiscountClaimDto, DiscountClaimExportQueryDto } from './claim-discount.dto';
import { buildClaimDiscountPdf, buildDiscountClaimPdf } from './claim-discount-pdf';

/**
 * Claim Discount: the discount given to customers on sales, to claim back from the manufacturer. Stays inside the caller's
 * branch scope; an Order Booker without `sales:view_all` only sees the sales they booked.
 */
@Controller('reports/claim-discount')
export class ClaimDiscountController {
  constructor(
    private readonly service: ClaimDiscountService,
    // The manufacturer and product pickers are the same as Claim Bonus's.
    private readonly claimBonus: ClaimBonusService,
    private readonly permissionResolver: PermissionResolverService,
  ) {}

  private async ownBooker(user: AuthenticatedUser) {
    return resolveOwnSalesScope(user, await this.permissionResolver.has(user, 'sales:view_all'));
  }

  @RequirePermission('claim_discount:read')
  @Get('filters')
  filters(@CurrentUser() user: AuthenticatedUser, @Query('branchId') branchId?: string) {
    return this.claimBonus.filters(user.tenantId, resolveBranchScope(user, branchId));
  }

  @RequirePermission('claim_discount:read')
  @Get('claims')
  async claims(@CurrentUser() user: AuthenticatedUser, @Query('branchId') branchId?: string) {
    return this.service.listClaims(user.tenantId, resolveBranchScope(user, branchId), await this.ownBooker(user));
  }

  @RequirePermission('claim_discount:read')
  @Get('claims/:claimNumber')
  async claimDetail(@CurrentUser() user: AuthenticatedUser, @Param('claimNumber', ParseIntPipe) claimNumber: number, @Query('branchId') branchId?: string) {
    return this.service.getClaim(user.tenantId, resolveBranchScope(user, branchId), await this.ownBooker(user), claimNumber);
  }

  @RequirePermission('claim_discount:export')
  @Get('claims/:claimNumber/export')
  async exportClaim(
    @CurrentUser() user: AuthenticatedUser,
    @Param('claimNumber', ParseIntPipe) claimNumber: number,
    @Query() q: DiscountClaimExportQueryDto,
    @Res() res: Response,
  ) {
    const claim = await this.service.getClaim(user.tenantId, resolveBranchScope(user, q.branchId), await this.ownBooker(user), claimNumber);
    if (q.format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="discount-claim-${claimNumber}.xlsx"`);
      res.end(await this.service.claimToXlsx(claim));
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="discount-claim-${claimNumber}.pdf"`);
    const doc = buildDiscountClaimPdf(claim, { ...(await this.service.brand(user.tenantId)), printedBy: user.username });
    doc.pipe(res);
    doc.end();
  }

  @RequirePermission('claim_discount:read')
  @Get()
  async report(@CurrentUser() user: AuthenticatedUser, @Query() q: ClaimDiscountQueryDto) {
    return this.service.report(user.tenantId, resolveBranchScope(user, q.branchId), await this.ownBooker(user), q, user.username);
  }

  @RequirePermission('claim_discount:export')
  @Get('export')
  async export(@CurrentUser() user: AuthenticatedUser, @Query() q: ClaimDiscountExportQueryDto, @Res() res: Response) {
    const report = await this.service.report(user.tenantId, resolveBranchScope(user, q.branchId), await this.ownBooker(user), q, user.username);
    if (q.format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="claim-discount.xlsx"');
      res.end(await this.service.toXlsx(report));
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="claim-discount.pdf"');
    const doc = buildClaimDiscountPdf(report, await this.service.logo(user.tenantId));
    doc.pipe(res);
    doc.end();
  }

  @RequirePermission('claim_discount:update')
  @Post('claims')
  @HttpCode(HttpStatus.CREATED)
  async claim(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateDiscountClaimDto, @Query('branchId') branchId?: string) {
    return this.service.createClaims(user.tenantId, resolveBranchScope(user, branchId), await this.ownBooker(user), user.userId, dto);
  }
}

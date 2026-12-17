import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedUser } from '@medicore/shared-types';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { resolveBranchScope } from '../../../common/branch/branch-scope.util';
import { resolveOwnSalesScope } from '../../../common/branch/order-booker-scope.util';
import { PermissionResolverService } from '../../roles/permission-resolver.service';
import { ClaimBonusService } from './claim-bonus.service';
import { ClaimBonusExportQueryDto, ClaimBonusQueryDto, ClaimExportQueryDto, CreateBonusClaimDto } from './claim-bonus.dto';
import { buildClaimBonusPdf } from './claim-bonus-pdf';
import { buildClaimPdf } from './claim-pdf';

/**
 * Claim Bonus: the bonus units given to customers on sales, to claim back from the manufacturer. Stays inside the caller's branch
 * scope; an Order Booker without `sales:view_all` only sees the sales they booked. CP/TP values need `claim_bonus:view_cost`.
 */
@Controller('reports/claim-bonus')
export class ClaimBonusController {
  constructor(
    private readonly service: ClaimBonusService,
    private readonly permissionResolver: PermissionResolverService,
  ) {}

  private async ownBooker(user: AuthenticatedUser) {
    return resolveOwnSalesScope(user, await this.permissionResolver.has(user, 'sales:view_all'));
  }

  @RequirePermission('claim_bonus:read')
  @Get('filters')
  filters(@CurrentUser() user: AuthenticatedUser, @Query('branchId') branchId?: string) {
    return this.service.filters(user.tenantId, resolveBranchScope(user, branchId));
  }

  @RequirePermission('claim_bonus:read')
  @Get('claims')
  async claims(@CurrentUser() user: AuthenticatedUser, @Query('branchId') branchId?: string) {
    return this.service.listClaims(
      user.tenantId,
      resolveBranchScope(user, branchId),
      await this.ownBooker(user),
      await this.permissionResolver.has(user, 'claim_bonus:view_cost'),
    );
  }

  @RequirePermission('claim_bonus:read')
  @Get('claims/:claimNumber')
  async claimDetail(@CurrentUser() user: AuthenticatedUser, @Param('claimNumber', ParseIntPipe) claimNumber: number, @Query('branchId') branchId?: string) {
    return this.service.getClaim(
      user.tenantId,
      resolveBranchScope(user, branchId),
      await this.ownBooker(user),
      claimNumber,
      await this.permissionResolver.has(user, 'claim_bonus:view_cost'),
    );
  }

  @RequirePermission('claim_bonus:export')
  @Get('claims/:claimNumber/export')
  async exportClaim(
    @CurrentUser() user: AuthenticatedUser,
    @Param('claimNumber', ParseIntPipe) claimNumber: number,
    @Query() q: ClaimExportQueryDto,
    @Res() res: Response,
  ) {
    const claim = await this.service.getClaim(
      user.tenantId,
      resolveBranchScope(user, q.branchId),
      await this.ownBooker(user),
      claimNumber,
      await this.permissionResolver.has(user, 'claim_bonus:view_cost'),
    );
    if (q.format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="claim-${claimNumber}.xlsx"`);
      res.end(await this.service.claimToXlsx(claim));
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="claim-${claimNumber}.pdf"`);
    const doc = buildClaimPdf(claim, { ...(await this.service.brand(user.tenantId)), printedBy: user.username });
    doc.pipe(res);
    doc.end();
  }

  @RequirePermission('claim_bonus:read')
  @Get()
  async report(@CurrentUser() user: AuthenticatedUser, @Query() q: ClaimBonusQueryDto) {
    return this.service.report(
      user.tenantId,
      resolveBranchScope(user, q.branchId),
      await this.ownBooker(user),
      q,
      await this.permissionResolver.has(user, 'claim_bonus:view_cost'),
      user.username,
    );
  }

  @RequirePermission('claim_bonus:export')
  @Get('export')
  async export(@CurrentUser() user: AuthenticatedUser, @Query() q: ClaimBonusExportQueryDto, @Res() res: Response) {
    const report = await this.service.report(
      user.tenantId,
      resolveBranchScope(user, q.branchId),
      await this.ownBooker(user),
      q,
      await this.permissionResolver.has(user, 'claim_bonus:view_cost'),
      user.username,
    );
    if (q.format === 'xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="claim-bonus.xlsx"');
      res.end(await this.service.toXlsx(report));
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="claim-bonus.pdf"');
    const doc = buildClaimBonusPdf(report, await this.service.logo(user.tenantId));
    doc.pipe(res);
    doc.end();
  }

  @RequirePermission('claim_bonus:update')
  @Post('claims')
  @HttpCode(HttpStatus.CREATED)
  async claim(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateBonusClaimDto, @Query('branchId') branchId?: string) {
    return this.service.createClaims(user.tenantId, resolveBranchScope(user, branchId), await this.ownBooker(user), user.userId, dto);
  }
}

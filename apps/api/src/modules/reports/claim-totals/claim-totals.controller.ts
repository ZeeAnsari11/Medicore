import { Controller, Get, Query } from '@nestjs/common';
import type { AuthenticatedUser } from '@medicore/shared-types';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator';
import { resolveBranchScope } from '../../../common/branch/branch-scope.util';
import { ClaimTotalsService } from './claim-totals.service';

/** Bonus and discount claimed in a period, shown on the Cash Flow page (whoever may see Cash Flow may see it). */
@Controller('reports/claim-totals')
export class ClaimTotalsController {
  constructor(private readonly service: ClaimTotalsService) {}

  @RequirePermission('acc_cash_flow:read')
  @Get()
  totals(
    @CurrentUser() user: AuthenticatedUser,
    @Query('branchId') branchId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.service.totals(user.tenantId, resolveBranchScope(user, branchId), startDate, endDate);
  }
}

import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { LendersService } from './lenders.service';
import { CreateLenderDto, CreateLenderPaymentDto } from './dto/lender.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { resolveBranchScope, resolveCreateBranch } from '../../common/branch/branch-scope.util';
import type { AuthenticatedUser } from '@medicore/shared-types';

@Controller('accounting/lenders')
export class LendersController {
  constructor(private readonly lendersService: LendersService) {}

  @RequirePermission('acc_loans:read')
  @Get()
  list(@CurrentUser() user: AuthenticatedUser, @Query('branchId') branchId?: string) {
    return this.lendersService.list(user.tenantId, resolveBranchScope(user, branchId));
  }

  @RequirePermission('acc_loans:create')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateLenderDto) {
    return { name: await this.lendersService.ensure(user.tenantId, resolveCreateBranch(user, dto.branchId), dto.name) };
  }

  @RequirePermission('acc_loans:create')
  @Post('payments')
  @HttpCode(HttpStatus.CREATED)
  async pay(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateLenderPaymentDto) {
    await this.lendersService.pay(user.tenantId, resolveCreateBranch(user, dto.branchId), user.userId, dto);
    return { ok: true };
  }
}

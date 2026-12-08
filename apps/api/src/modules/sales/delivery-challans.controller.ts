import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { DeliveryChallansService } from './delivery-challans.service';
import { OrderBookersService } from './order-bookers.service';
import { CreateDeliveryChallanDto, ListDeliveryChallansQueryDto, OpenChallansQueryDto } from './dto/delivery-challan.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { resolveBranchScope, resolveCreateBranch, isAdminUser } from '../../common/branch/branch-scope.util';
import { ownSalesOnly } from '../../common/branch/order-booker-scope.util';
import type { AuthenticatedUser } from '@medicore/shared-types';

/** Delivery challans: goods handed to a customer before a sale is placed (stock out, no amount, no ledger entry). */
@Controller('delivery-challans')
export class DeliveryChallansController {
  constructor(
    private readonly service: DeliveryChallansService,
    private readonly orderBookers: OrderBookersService,
  ) {}

  @RequirePermission('delivery_challan:read')
  @Get()
  async list(@CurrentUser() user: AuthenticatedUser, @Query() query: ListDeliveryChallansQueryDto) {
    return this.service.list(user.tenantId, resolveBranchScope(user, query.branchId), query, await ownSalesOnly(user));
  }

  /** The customer's OPEN challans, for the new sale form (any booker's: they all go into the next sale). */
  @RequirePermission('sales:create')
  @Get('open')
  async open(@CurrentUser() user: AuthenticatedUser, @Query() query: OpenChallansQueryDto) {
    return this.service.openForCustomer(user.tenantId, resolveBranchScope(user, query.branchId), query.customerId);
  }

  @RequirePermission('delivery_challan:read')
  @Get(':id')
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Query('branchId') branchId?: string) {
    return this.service.findOne(user.tenantId, resolveBranchScope(user, branchId), id, await ownSalesOnly(user));
  }

  @RequirePermission('delivery_challan:create')
  @Post()
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateDeliveryChallanDto) {
    const scope = resolveCreateBranch(user, dto.branchId);
    const orderBooker = await this.orderBookers.resolveForCreate(user, scope, dto.orderBookerId, isAdminUser(user));
    return this.service.createChallan(user.tenantId, scope, user.userId, dto, orderBooker, isAdminUser(user));
  }

  @RequirePermission('delivery_challan:cancel')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Query('branchId') branchId?: string) {
    return this.service.cancel(user.tenantId, resolveBranchScope(user, branchId), user.userId, id, await ownSalesOnly(user));
  }
}

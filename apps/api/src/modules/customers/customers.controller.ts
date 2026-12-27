import { CachedGet } from '../../common/cache/cached-get.decorator';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CustomersService } from './customers.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { UpdateCustomerStatusDto } from './dto/update-customer-status.dto';
import { InvoiceBalanceConfigDto } from './dto/invoice-balance-config.dto';
import { InvoiceRemarksConfigDto } from './dto/invoice-remarks-config.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { resolveCreateBranch } from '../../common/branch/branch-scope.util';
import { karachiDayEnd } from '../../common/time/karachi-time';
import type { AuthenticatedUser } from '@medicore/shared-types';

@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @RequirePermission('configurations:read')
  @Get('invoice-balance-config')
  invoiceBalanceConfig(@CurrentUser() user: AuthenticatedUser, @Query('branchId') branchId: string) {
    return this.customersService.invoiceBalanceConfig(user.tenantId, branchId);
  }

  @RequirePermission('configurations:read')
  @Get('invoice-remarks-config')
  invoiceRemarksConfig(@CurrentUser() user: AuthenticatedUser, @Query('branchId') branchId: string) {
    return this.customersService.invoiceRemarksConfig(user.tenantId, branchId);
  }

  @RequirePermission('configurations:update')
  @Patch('invoice-remarks-config')
  setInvoiceRemarksConfig(@CurrentUser() user: AuthenticatedUser, @Body() dto: InvoiceRemarksConfigDto) {
    return this.customersService.setInvoiceRemarksForBranch(user.tenantId, dto.branchId, dto.enabled);
  }

  @RequirePermission('configurations:update')
  @Patch('invoice-balance-config')
  setInvoiceBalanceConfig(@CurrentUser() user: AuthenticatedUser, @Body() dto: InvoiceBalanceConfigDto) {
    return this.customersService.setInvoiceBalanceForBranch(user.tenantId, dto.branchId, dto.enabled);
  }

  @RequirePermission('customers:read', 'sales:create')
  @CachedGet(30)
  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
    /** yyyy-mm-dd: balances (and the last sale) as they stood at the end of that day, Pakistan time. */
    @Query('asOf') asOfDay?: string,
  ) {
    const asOf = asOfDay && /^\d{4}-\d{2}-\d{2}$/.test(asOfDay) ? karachiDayEnd(asOfDay) : undefined;
    const [customers, balances, totals] = await Promise.all([
      this.customersService.listForTenant(user.tenantId, search),
      this.customersService.getAllBalances(user.tenantId, asOf),
      this.customersService.saleTotals(user.tenantId, asOf),
    ]);
    return customers.map((c) => this.customersService.toCustomerResponse(c, balances[c.id] ?? 0, totals[c.id] ?? { sold: 0, received: 0 }));
  }

  @RequirePermission('customers:create', 'sales:create')
  @Post()
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateCustomerDto) {
    const branchId = resolveCreateBranch(user, dto.branchId);
    const customer = await this.customersService.createCustomer(user.tenantId, { ...dto, branchId });
    return this.customersService.toCustomerResponse(customer);
  }

  @RequirePermission('customers:update')
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    const customer = await this.customersService.updateCustomer(user.tenantId, id, dto);
    return this.customersService.toCustomerResponse(customer);
  }

  @RequirePermission('customers:update')
  @Patch(':id/status')
  async setStatus(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string, @Body() dto: UpdateCustomerStatusDto) {
    const customer = await this.customersService.setStatus(user.tenantId, id, dto.isActive);
    return this.customersService.toCustomerResponse(customer);
  }
}

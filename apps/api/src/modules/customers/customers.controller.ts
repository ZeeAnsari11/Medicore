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
  Query,
} from '@nestjs/common';
import { CustomersService } from './customers.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { InvoiceBalanceConfigDto } from './dto/invoice-balance-config.dto';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { resolveCreateBranch } from '../../common/branch/branch-scope.util';
import type { AuthenticatedUser } from '@medicore/shared-types';

@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @RequirePermission('configurations:read')
  @Get('invoice-balance-config')
  invoiceBalanceConfig(@CurrentUser() user: AuthenticatedUser, @Query('branchId') branchId: string) {
    return this.customersService.invoiceBalanceConfig(user.tenantId, branchId);
  }

  @RequirePermission('configurations:update')
  @Patch('invoice-balance-config')
  setInvoiceBalanceConfig(@CurrentUser() user: AuthenticatedUser, @Body() dto: InvoiceBalanceConfigDto) {
    return this.customersService.setInvoiceBalanceForBranch(user.tenantId, dto.branchId, dto.enabled);
  }

  @RequirePermission('customers:read', 'sales:create')
  @Get()
  async list(@CurrentUser() user: AuthenticatedUser, @Query('search') search?: string) {
    const [customers, balances, totals] = await Promise.all([
      this.customersService.listForTenant(user.tenantId, search),
      this.customersService.getAllBalances(user.tenantId),
      this.customersService.saleTotals(user.tenantId),
    ]);
    return customers.map((c) => this.customersService.toCustomerResponse(c, balances[c.id] ?? 0, totals[c.id] ?? { sold: 0, received: 0 }));
  }

  @RequirePermission('customers:create')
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

  @RequirePermission('customers:delete')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    await this.customersService.deleteCustomer(user.tenantId, id);
  }
}

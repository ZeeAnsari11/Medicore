import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Post, Put } from '@nestjs/common';
import { PinService } from './pin.service';
import { SetPinDto, VerifyPinDto } from './dto/pin.dto';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UsersService } from '../users/users.service';
import { TenantsService } from '../tenants/tenants.service';
import { PermissionResolverService } from '../roles/permission-resolver.service';
import type { AuthenticatedUser } from '@medicore/shared-types';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly permissionResolver: PermissionResolverService,
    private readonly usersService: UsersService,
    private readonly tenantsService: TenantsService,
    private readonly pinService: PinService,
  ) {}

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser) {
    const resolved = await this.permissionResolver.resolve(user);
    const record = await this.usersService.findById(user.userId);
    const tenant = await this.tenantsService.findById(user.tenantId);
    return {
      ...user,
      fullName: record?.fullName,
      tenantName: tenant?.name,
      permissions: resolved.permissions,
    };
  }

  /** Whether this user has a lock PIN, and its hash so the PWA can check it offline. */
  @Get('pin')
  pin(@CurrentUser() user: AuthenticatedUser) {
    return this.pinService.record(user.userId);
  }

  /** Sets or changes the lock PIN (for the web app and the PWA alike). */
  @Put('pin')
  setPin(@CurrentUser() user: AuthenticatedUser, @Body() dto: SetPinDto) {
    return this.pinService.set(user.userId, dto.pin).then((record) => ({ configured: true, record }));
  }

  @Delete('pin')
  async clearPin(@CurrentUser() user: AuthenticatedUser) {
    await this.pinService.clear(user.userId);
    return { configured: false };
  }

  @HttpCode(HttpStatus.OK)
  @Post('pin/verify')
  async verifyPin(@CurrentUser() user: AuthenticatedUser, @Body() dto: VerifyPinDto) {
    await this.pinService.verify(user.userId, dto.pin);
    return { ok: true };
  }

  @HttpCode(HttpStatus.OK)
  @Post('impersonation/exit')
  exitImpersonation(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.endImpersonation(user);
  }
}

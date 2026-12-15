import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { SystemRole, TenantStatus } from '@medicore/shared-types';
import { CacheService } from '../cache/cache.service';
import { TenantsService } from '../../modules/tenants/tenants.service';
import { RequestWithUser } from '../interfaces/request-with-user.interface';

@Injectable()
export class TenantStatusGuard implements CanActivate {
  constructor(
    private readonly tenantsService: TenantsService,
    private readonly cache: CacheService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest<RequestWithUser>();

    // No user means an unauthenticated/@Public() route — nothing to check here,
    // JwtAuthGuard already handled it. A SUPER_ADMIN's reserved tenant is never
    // suspended in practice, but the check is skipped for them regardless so a
    // stray toggle can never lock the platform owner out.
    if (!user || user.systemRole === SystemRole.SUPER_ADMIN) {
      return true;
    }

    // Looked up once every 30 seconds per tenant (TenantsService clears it the moment the status changes).
    const status = await this.cache.wrap<string>(`tenant:${user.tenantId}:status`, 30, async () => {
      const tenant = await this.tenantsService.findById(user.tenantId);
      return tenant ? tenant.status : 'MISSING';
    });
    if (status === 'MISSING' || status === TenantStatus.SUSPENDED) {
      throw new ForbiddenException(
        'Your organization has been suspended. Contact your administrator.',
      );
    }

    return true;
  }
}

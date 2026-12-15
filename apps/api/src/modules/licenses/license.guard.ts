import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { isValidObjectId } from 'mongoose';
import { LicensesService } from './licenses.service';
import { RequestWithUser } from '../../common/interfaces/request-with-user.interface';
import { tenantStorage } from '../../common/tenancy/tenant-context';

/** Sign-in, the license notice itself and the branch list (to switch branch) stay reachable for an expired branch. */
const ALWAYS_OPEN = /\/(auth|license)(\/|$|\?)|\/branches(\?|$)/;

/**
 * Blocks requests that work on a branch whose license is expired or suspended. The branch is the one in force for the
 * request (a branch user's own; an admin's selected branch) plus any `branchId` named in the body of a write, so an
 * admin on "all branches" cannot create records for an expired branch either. Platform owners are never blocked.
 */
@Injectable()
export class LicenseGuard implements CanActivate {
  constructor(private readonly licenses: LicensesService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const { user } = req;
    if (!user || user.systemRole) return true;
    if (ALWAYS_OPEN.test(req.originalUrl ?? req.url ?? '')) return true;

    const branches = new Set<string>();
    const selected = tenantStorage.getStore()?.branch?.selectedBranchId;
    if (selected) branches.add(selected);
    const bodyBranch = (req.body as { branchId?: unknown } | undefined)?.branchId;
    if (req.method !== 'GET' && typeof bodyBranch === 'string' && isValidObjectId(bodyBranch)) branches.add(bodyBranch);

    for (const branchId of branches) await this.licenses.assertUsable(user.tenantId, branchId);
    return true;
  }
}

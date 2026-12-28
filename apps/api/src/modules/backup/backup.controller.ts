import { Controller, ForbiddenException, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedUser } from '@medicore/shared-types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { isAdminUser } from '../../common/branch/branch-scope.util';
import { BackupService, backupFileName } from './backup.service';

@Controller('backup')
export class BackupController {
  constructor(private readonly backupService: BackupService) {}

  /** The tenant's whole database up to now, as a zip for the admin to keep. Admins only: no role permission grants it. */
  @Get('download')
  async download(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    if (!isAdminUser(user))
      throw new ForbiddenException('Only an admin can download a database backup');
    const fileName = backupFileName(await this.backupService.tenantName(user.tenantId), new Date());
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    try {
      await this.backupService.write(user.tenantId, res);
    } catch (err) {
      // Headers are already sent: cutting the connection makes the download fail instead of saving a broken zip.
      res.destroy(err as Error);
    }
  }
}

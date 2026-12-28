import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import type { Response } from 'express';
import { SystemRole } from '@medicore/shared-types';
import { CrossTenant } from '../../common/decorators/cross-tenant.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CacheService } from '../../common/cache/cache.service';
import { BackupService, backupFileName } from './backup.service';
import { BackupFileError, parseBackup, restoreTenant, type ParsedBackup } from './backup-restore';

/** Same lifetime as the response cache's own version keys. */
const VERSION_TTL_SECONDS = 24 * 60 * 60;

/** Platform (super admin) backup tools for one tenant: take a backup, or restore one. Tenant admins can only download. */
@CrossTenant()
@Controller('platform/tenants')
export class PlatformBackupController {
  constructor(
    private readonly backupService: BackupService,
    private readonly cache: CacheService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  @Roles(SystemRole.SUPER_ADMIN)
  @Get(':id/backup')
  async download(@Param('id') id: string, @Res() res: Response) {
    const tenantId = this.validId(id);
    const tenant = await this.connection
      .collection('tenants')
      .findOne({ _id: tenantId }, { projection: { name: 1 } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${backupFileName(String(tenant.name ?? 'tenant'), new Date())}"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    try {
      await this.backupService.write(id, res);
    } catch (err) {
      res.destroy(err as Error);
    }
  }

  /**
   * Replaces the tenant's data with an uploaded backup, all or nothing (one transaction). The backup must be this
   * tenant's, and `confirm` must be the tenant's slug, so a click alone cannot wipe a tenant.
   */
  @Roles(SystemRole.SUPER_ADMIN)
  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 } }))
  async restore(
    @Param('id') id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body('confirm') confirm?: string,
  ) {
    const tenantId = this.validId(id);
    if (!file?.buffer?.length)
      throw new BadRequestException('Choose a backup file (.zip) to restore');
    const tenant = await this.connection
      .collection('tenants')
      .findOne({ _id: tenantId }, { projection: { name: 1, slug: 1 } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    if (!confirm || confirm.trim() !== tenant.slug)
      throw new BadRequestException(
        `Type the tenant's slug (${tenant.slug}) to confirm the restore`,
      );

    let backup: ParsedBackup;
    try {
      backup = parseBackup(new Uint8Array(file.buffer));
    } catch (err) {
      throw new BadRequestException(
        err instanceof BackupFileError ? err.message : 'The backup file could not be read',
      );
    }
    if (!backup.tenantId.equals(tenantId)) {
      throw new BadRequestException(
        `This backup belongs to ${backup.manifest.tenantName || 'another tenant'}, not ${String(tenant.name)}`,
      );
    }

    const db = this.connection.db!;
    const restored = await this.connection.transaction((session) =>
      restoreTenant(db, backup, session),
    );
    // Cached answers, sessions' user records and permissions of this tenant are now stale.
    await Promise.all([
      this.cache.bump(`ver:${id}`, VERSION_TTL_SECONDS),
      this.cache.invalidateUser(),
      this.cache.invalidateRoles(),
    ]);
    return {
      tenantName: backup.manifest.tenantName,
      backupCreatedAt: backup.manifest.createdAt,
      documents: Object.values(restored).reduce((a, b) => a + b, 0),
      collections: restored,
    };
  }

  private validId(id: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(id)) throw new BadRequestException('Invalid tenant id');
    return new Types.ObjectId(id);
  }
}

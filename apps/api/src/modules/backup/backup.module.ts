import { Module } from '@nestjs/common';
import { BackupController } from './backup.controller';
import { BackupService } from './backup.service';
import { PlatformBackupController } from './platform-backup.controller';

@Module({
  controllers: [BackupController, PlatformBackupController],
  providers: [BackupService],
})
export class BackupModule {}

'use client';

import { useEffect, useState } from 'react';
import { Button, Card, CardContent, CardHeader, CardTitle, toast } from '@medicore/ui';
import { ApiError, apiFetchBlob } from '@/lib/api-client';
import { useAuth } from '@/hooks/use-auth';
import { canPickFolder, getBackupFolder, pickBackupFolder, saveToFolder, type BackupFolder } from '@/lib/backup-folder';

const LAST_BACKUP_KEY = 'medicore_last_backup_at';

/** Same name the API gives the file: medicore-backup-<company>-<yyyy-mm-dd_hhmm>.zip, in Pakistan time. */
function backupFileName(company: string, at = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  const slug = company.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tenant';
  return `medicore-backup-${slug}-${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}.zip`;
}

function readLastBackup(): string | null {
  try {
    return localStorage.getItem(LAST_BACKUP_KEY);
  } catch {
    return null;
  }
}

/** Admin only (the page shows it to admins): the company's whole database up to now, saved to a folder on this computer. */
export function BackupCard() {
  const { user } = useAuth();
  const [folder, setFolder] = useState<BackupFolder | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const folderSupported = canPickFolder();

  useEffect(() => {
    void getBackupFolder().then((saved) => {
      setFolder(saved);
      setLastBackup(readLastBackup());
    });
  }, []);

  const chooseFolder = async () => {
    try {
      const picked = await pickBackupFolder();
      if (picked) setFolder(picked);
    } catch {
      toast.error('Could not use that folder');
    }
  };

  const download = async () => {
    setBusy(true);
    try {
      const blob = await apiFetchBlob('/backup/download');
      const fileName = backupFileName(user?.tenantName ?? 'tenant');
      if (folder && (await saveToFolder(folder, fileName, blob))) {
        toast.success(`Backup saved to ${folder.name}/${fileName}`);
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        toast.success('Backup downloaded');
      }
      const now = new Date().toISOString();
      try {
        localStorage.setItem(LAST_BACKUP_KEY, now);
      } catch {
        // the date is only a reminder; the backup itself is saved
      }
      setLastBackup(now);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Backup failed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Database backup</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Downloads all of your company&apos;s data up to now (every branch) as one .zip file to keep on this computer. To restore
          from a backup, contact Medicore support.
        </p>
        {folderSupported ? (
          <p>
            Save to: <span className="font-medium">{folder ? folder.name : 'Downloads (no folder chosen)'}</span>
          </p>
        ) : (
          <p className="text-muted-foreground">Backups go to your Downloads folder. Use Chrome or Edge on a computer to save them to a folder of your choice.</p>
        )}
        {lastBackup && <p className="text-muted-foreground">Last backup from this browser: {new Date(lastBackup).toLocaleString('en-GB')}</p>}
        <div className="flex flex-wrap gap-2">
          {folderSupported && (
            <Button variant="outline" disabled={busy} onClick={() => void chooseFolder()}>
              {folder ? 'Change folder' : 'Choose backup folder'}
            </Button>
          )}
          <Button disabled={busy} onClick={() => void download()}>
            {busy ? 'Preparing backup…' : 'Download database backup'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

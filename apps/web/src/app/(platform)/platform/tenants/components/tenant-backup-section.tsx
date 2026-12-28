'use client';

import { useRef, useState } from 'react';
import { Button, Input, Label, toast } from '@medicore/ui';
import { ApiError, apiFetch, apiFetchBlob } from '@/lib/api-client';
import type { Tenant } from '@medicore/shared-types';

interface RestoreResult {
  tenantName: string;
  backupCreatedAt: string;
  documents: number;
}

/**
 * Platform only: take a backup of this tenant, or restore one (the tenant's data becomes exactly the backup's). Restoring
 * needs the tenant's slug typed in, and the API checks the file is this tenant's before changing anything.
 */
export function TenantBackupSection({ tenant }: { tenant: Tenant }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      const blob = await apiFetchBlob(`/platform/tenants/${tenant.id}/backup`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `medicore-backup-${tenant.slug}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Backup failed');
    } finally {
      setDownloading(false);
    }
  };

  const restore = async () => {
    if (!file) return;
    setRestoring(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('confirm', confirm.trim());
      const result = await apiFetch<RestoreResult>(`/platform/tenants/${tenant.id}/restore`, { method: 'POST', body: form });
      toast.success(`${result.tenantName} restored from the backup of ${new Date(result.backupCreatedAt).toLocaleString('en-GB')} (${result.documents} records)`);
      setFile(null);
      setConfirm('');
      if (fileInput.current) fileInput.current.value = '';
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Restore failed; nothing was changed');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-3 border-t pt-4">
      <p className="text-xs text-muted-foreground">Database backup</p>
      <Button type="button" variant="outline" size="sm" disabled={downloading} onClick={() => void download()}>
        {downloading ? 'Preparing backup…' : 'Download backup now'}
      </Button>

      <div className="space-y-1.5">
        <Label htmlFor="restore-file">Restore from a backup</Label>
        <Input
          ref={fileInput}
          id="restore-file"
          type="file"
          accept=".zip,application/zip"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <p className="text-xs text-muted-foreground">
          Replaces all of this tenant&apos;s data with the backup&apos;s: anything added after it was taken is lost. Download a
          backup now first if you may need today&apos;s data.
        </p>
      </div>
      {file && (
        <div className="space-y-1.5">
          <Label htmlFor="restore-confirm">
            Type <span className="font-mono">{tenant.slug}</span> to confirm
          </Label>
          <Input id="restore-confirm" autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={restoring || confirm.trim() !== tenant.slug}
            onClick={() => void restore()}
          >
            {restoring ? 'Restoring…' : 'Restore backup'}
          </Button>
        </div>
      )}
    </div>
  );
}

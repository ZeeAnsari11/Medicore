import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types, mongo } from 'mongoose';
import type { Writable } from 'stream';
import { Zip, ZipDeflate } from 'fflate';

/** Bumped when the layout of a backup changes, so the restore script can refuse a file it does not understand. */
export const BACKUP_FORMAT_VERSION = 1;

/** Tenant-linked collections that belong to the platform (billing, licences, support log), not to the customer's data. */
export const PLATFORM_COLLECTIONS = new Set(['subscriptions', 'branch_licenses', 'impersonation_logs']);

const { EJSON } = mongo.BSON;

export interface BackupManifest {
  formatVersion: number;
  tenantId: string;
  tenantName: string;
  /** ISO time the backup was taken. */
  createdAt: string;
  /** Deployed commit, when known (Vercel sets it). */
  appCommit?: string;
  /** Documents written per collection (`<collection>.ndjson` in the zip). */
  collections: Record<string, number>;
}

/**
 * Every collection holding a tenant's data: each model whose `tenantId` is required (the same test the tenant-scope
 * plugin uses, so new modules are picked up on their own), less the platform-owned ones, plus `permissions` (its
 * `tenantId` is optional because system permissions have none; the tenant's own ones are kept).
 */
export function tenantCollections(connection: Connection): string[] {
  const names = new Set<string>(['permissions']);
  for (const model of Object.values(connection.models)) {
    const tenantPath = model.schema.path('tenantId') as { isRequired?: boolean } | undefined;
    const name = model.collection.collectionName;
    if (tenantPath?.isRequired && !PLATFORM_COLLECTIONS.has(name)) names.add(name);
  }
  return [...names].sort();
}

/** `medicore-backup-<company>-<yyyy-mm-dd_hhmm>.zip`, in Pakistan time. */
export function backupFileName(tenantName: string, at: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const slug =
    tenantName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'tenant';
  return `medicore-backup-${slug}-${parts.year}-${parts.month}-${parts.day}_${parts.hour}${parts.minute}.zip`;
}

@Injectable()
export class BackupService {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async tenantName(tenantId: string): Promise<string> {
    const tenant = await this.connection
      .collection('tenants')
      .findOne({ _id: new Types.ObjectId(tenantId) }, { projection: { name: 1 } });
    return (tenant?.name as string | undefined) ?? 'tenant';
  }

  /**
   * Streams the tenant's whole database into `out` as a zip: `manifest.json`, `tenant.json` and one `<collection>.ndjson`
   * per collection (one document per line, canonical Extended JSON so ObjectIds, dates and images restore exactly).
   * Reads the raw collections with an explicit `tenantId` filter (from the verified token), so every branch is included
   * and nothing of another tenant can be. Restored with scripts/restore-tenant-backup.ts.
   */
  async write(tenantId: string, out: Writable): Promise<BackupManifest> {
    const tid = new Types.ObjectId(tenantId);
    const encoder = new TextEncoder();
    // Set by the zip callback; an object so the loop below sees the update.
    const state: { failed: Error | null } = { failed: null };
    const zip = new Zip((err, chunk, final) => {
      if (err) {
        state.failed = err;
        out.destroy(err);
        return;
      }
      out.write(chunk);
      if (final) out.end();
    });
    // Waits while the client is behind, so a big tenant never piles up in memory.
    const drained = () =>
      out.writableNeedDrain
        ? new Promise<void>((resolve) => out.once('drain', () => resolve()))
        : Promise.resolve();
    const addFile = (name: string, text: string) => {
      const file = new ZipDeflate(name, { level: 6 });
      zip.add(file);
      file.push(encoder.encode(text), true);
    };

    const tenant = await this.connection.collection('tenants').findOne({ _id: tid });
    addFile('tenant.json', EJSON.stringify(tenant, undefined, 2, { relaxed: false }));
    const counts: Record<string, number> = {};
    for (const name of tenantCollections(this.connection)) {
      const file = new ZipDeflate(`${name}.ndjson`, { level: 6 });
      zip.add(file);
      let count = 0;
      let buffer = '';
      for await (const doc of this.connection.collection(name).find({ tenantId: tid })) {
        if (state.failed) throw state.failed;
        buffer += `${EJSON.stringify(doc, { relaxed: false })}\n`;
        count += 1;
        if (buffer.length >= 64 * 1024) {
          file.push(encoder.encode(buffer));
          buffer = '';
          await drained();
        }
      }
      file.push(encoder.encode(buffer), true);
      counts[name] = count;
    }

    const manifest: BackupManifest = {
      formatVersion: BACKUP_FORMAT_VERSION,
      tenantId,
      tenantName: (tenant?.name as string | undefined) ?? '',
      createdAt: new Date().toISOString(),
      appCommit: process.env.VERCEL_GIT_COMMIT_SHA,
      collections: counts,
    };
    // Plain JSON, readable by anyone opening the zip.
    addFile('manifest.json', JSON.stringify(manifest, null, 2));
    zip.end();
    return manifest;
  }
}

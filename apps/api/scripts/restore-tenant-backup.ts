/**
 * Restore one tenant from a backup zip downloaded in Settings ("Download database backup"). Developer only: admins can
 * download a backup but never restore one.
 *
 *   PLAN (default, writes nothing):  npm run backup:restore -- --file ./medicore-backup-acme-2026-12-24_1030.zip
 *   APPLY:                           npm run backup:restore -- --file <zip> --yes
 *
 * Options:
 *   --file <zip>       the backup to restore (required)
 *   --uri <mongo-uri>  target database (default MONGO_URI, else the local dev database)
 *   --tenant <id>      must match the tenant in the backup; a guard against restoring the wrong customer's file
 *   --allow-remote     needed for any non-local database (production)
 *   --yes              actually write; without it the script only prints what it would do
 *
 * For every collection in the backup, this tenant's documents are deleted and the backed-up ones inserted as they were
 * (same ids, dates and images); the tenant record itself is replaced. Other tenants are never touched. Take a
 * `mongodump` of the target first, and run it while nobody from that tenant is working.
 *
 * The same command loads a customer's data into a local MongoDB, so the backend can run on their machine from a backup.
 */
import { readFileSync } from 'fs';
import mongoose from 'mongoose';
import {
  BackupFileError,
  parseBackup,
  restoreTenant,
  type ParsedBackup,
} from '../src/modules/backup/backup-restore';

const isLocal = (uri: string) =>
  !uri.startsWith('mongodb+srv:') &&
  /^mongodb:\/\/([^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?[/,?]/.test(uri);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main() {
  const file = arg('file') ?? fail('Pass the backup with --file <zip>.');
  const uri =
    arg('uri') ?? process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/medicore_dev?replicaSet=rs0';
  const apply = process.argv.includes('--yes');
  if (!isLocal(uri) && !process.argv.includes('--allow-remote')) {
    fail('Refusing to run against a non-local database. Pass --allow-remote if that is intended.');
  }

  // Read and check everything before touching the database.
  let backup: ParsedBackup;
  try {
    backup = parseBackup(new Uint8Array(readFileSync(file)));
  } catch (err) {
    fail(err instanceof BackupFileError ? err.message : String(err));
  }
  const { manifest, tenantId, data } = backup;
  const wanted = arg('tenant');
  if (wanted && wanted !== manifest.tenantId) {
    fail(`This backup is for tenant ${manifest.tenantId} (${manifest.tenantName}), not ${wanted}.`);
  }

  const connection = await mongoose.createConnection(uri).asPromise();
  const db = connection.db ?? fail('No database selected in the connection string.');
  try {
    console.log(apply ? 'APPLY' : 'PLAN (nothing is written; pass --yes to restore)');
    console.log(
      `Tenant ${manifest.tenantName} (${manifest.tenantId}), backup taken ${manifest.createdAt}, into ${db.databaseName}`,
    );
    for (const [name, docs] of data) {
      const current = await db.collection(name).countDocuments({ tenantId });
      console.log(
        `  ${name.padEnd(28)} now ${String(current).padStart(7)}  ->  backup ${String(docs.length).padStart(7)}`,
      );
    }
    if (!apply) return;
    await connection.transaction((session) => restoreTenant(db, backup, session));
    console.log('Done: restored in one transaction.');
  } finally {
    await connection.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { Types, mongo } from 'mongoose';
import { strFromU8, unzipSync } from 'fflate';
import { BACKUP_FORMAT_VERSION, type BackupManifest } from './backup.service';

const { EJSON } = mongo.BSON;
const BATCH = 1000;

type Doc = Record<string, unknown>;

/** A backup file that cannot be restored; the message says why, in words for the person restoring. */
export class BackupFileError extends Error {}

export interface ParsedBackup {
  manifest: BackupManifest;
  tenantId: Types.ObjectId;
  tenantDoc: Doc | null;
  /** Documents per collection, in the backup's order. */
  data: Map<string, Doc[]>;
}

/**
 * Reads and checks a backup zip (from Settings, "Download database backup") without touching any database: the format
 * is known, every collection's count matches the manifest, and every document belongs to the backup's tenant.
 */
export function parseBackup(zip: Uint8Array): ParsedBackup {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zip);
  } catch {
    throw new BackupFileError('This is not a zip file.');
  }
  if (!entries['manifest.json'])
    throw new BackupFileError('Not a Medicore backup: manifest.json is missing.');
  const manifest = JSON.parse(strFromU8(entries['manifest.json'])) as BackupManifest;
  if (manifest.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new BackupFileError(
      `Backup format ${manifest.formatVersion} is not supported (expected ${BACKUP_FORMAT_VERSION}).`,
    );
  }
  const tenantId = new Types.ObjectId(manifest.tenantId);
  const tenantDoc = entries['tenant.json']
    ? (EJSON.parse(strFromU8(entries['tenant.json']), { relaxed: false }) as Doc | null)
    : null;
  const data = new Map<string, Doc[]>();
  for (const [name, expected] of Object.entries(manifest.collections)) {
    const raw = entries[`${name}.ndjson`];
    if (!raw) throw new BackupFileError(`${name}.ndjson is missing from the backup.`);
    const docs = strFromU8(raw)
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => EJSON.parse(line, { relaxed: false }) as Doc);
    if (docs.length !== expected) {
      throw new BackupFileError(
        `${name}: the backup holds ${docs.length} documents but its manifest says ${expected}; the file is damaged.`,
      );
    }
    if (docs.some((d) => !tenantId.equals(d.tenantId as Types.ObjectId))) {
      throw new BackupFileError(`${name}: holds documents of another tenant; refusing.`);
    }
    data.set(name, docs);
  }
  return { manifest, tenantId, tenantDoc, data };
}

/**
 * Makes the tenant's data exactly the backup's: per collection, this tenant's documents are deleted and the backed-up
 * ones inserted as they were (same ids, dates and images), and the tenant record is replaced. Uses the raw driver, so
 * the tenant plugins and validators stay out of it; other tenants are never touched. Pass a session to make it one
 * transaction. Returns the documents restored per collection.
 */
export async function restoreTenant(
  db: mongo.Db,
  backup: ParsedBackup,
  session?: mongo.ClientSession,
): Promise<Record<string, number>> {
  const { tenantId, tenantDoc, data } = backup;
  if (tenantDoc)
    await db
      .collection('tenants')
      .replaceOne({ _id: tenantId }, tenantDoc, { upsert: true, session });
  const restored: Record<string, number> = {};
  for (const [name, docs] of data) {
    const collection = db.collection(name);
    await collection.deleteMany({ tenantId }, { session });
    for (let i = 0; i < docs.length; i += BATCH)
      await collection.insertMany(docs.slice(i, i + BATCH), { session });
    restored[name] = docs.length;
  }
  return restored;
}

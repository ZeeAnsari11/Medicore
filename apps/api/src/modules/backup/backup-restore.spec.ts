import { Types, mongo } from 'mongoose';
import { strToU8, zipSync } from 'fflate';
import { BackupFileError, parseBackup, restoreTenant } from './backup-restore';

const { EJSON } = mongo.BSON;

const tenantId = new Types.ObjectId();
const line = (doc: Record<string, unknown>) => `${EJSON.stringify(doc, { relaxed: false })}\n`;

function backupZip(sales: Array<Record<string, unknown>>, manifestCount = sales.length) {
  return zipSync({
    'manifest.json': strToU8(
      JSON.stringify({
        formatVersion: 1,
        tenantId: String(tenantId),
        tenantName: 'Pharma X',
        createdAt: '2026-12-24T00:00:00Z',
        collections: { sales: manifestCount },
      }),
    ),
    'tenant.json': strToU8(
      EJSON.stringify({ _id: tenantId, name: 'Pharma X' }, { relaxed: false }),
    ),
    'sales.ndjson': strToU8(sales.map(line).join('')),
  });
}

describe('parseBackup', () => {
  it('reads a valid backup with its documents typed as they were', () => {
    const sale = {
      _id: new Types.ObjectId(),
      tenantId,
      saleDate: new Date('2026-12-01T00:00:00Z'),
    };
    const parsed = parseBackup(backupZip([sale]));
    expect(parsed.tenantId.equals(tenantId)).toBe(true);
    const [restored] = parsed.data.get('sales')!;
    expect((restored._id as Types.ObjectId).equals(sale._id)).toBe(true);
    expect(restored.saleDate).toEqual(sale.saleDate);
  });

  it('refuses a file that is not a zip, a damaged one, or one holding another tenant’s documents', () => {
    expect(() => parseBackup(strToU8('hello'))).toThrow(BackupFileError);
    expect(() => parseBackup(backupZip([{ _id: new Types.ObjectId(), tenantId }], 2))).toThrow(
      /manifest says 2/,
    );
    expect(() =>
      parseBackup(backupZip([{ _id: new Types.ObjectId(), tenantId: new Types.ObjectId() }])),
    ).toThrow(/another tenant/);
  });
});

describe('restoreTenant', () => {
  it('replaces only this tenant’s documents and the tenant record', async () => {
    const calls: string[] = [];
    const db = {
      collection: (name: string) => ({
        replaceOne: (filter: { _id: Types.ObjectId }) => {
          calls.push(`${name}.replaceOne ${String(filter._id)}`);
          return Promise.resolve();
        },
        deleteMany: (filter: { tenantId: Types.ObjectId }) => {
          calls.push(`${name}.deleteMany ${String(filter.tenantId)}`);
          return Promise.resolve();
        },
        insertMany: (docs: unknown[]) => {
          calls.push(`${name}.insertMany ${docs.length}`);
          return Promise.resolve();
        },
      }),
    } as unknown as mongo.Db;
    const backup = parseBackup(
      backupZip([
        { _id: new Types.ObjectId(), tenantId },
        { _id: new Types.ObjectId(), tenantId },
      ]),
    );
    expect(await restoreTenant(db, backup)).toEqual({ sales: 2 });
    expect(calls).toEqual([
      `tenants.replaceOne ${String(tenantId)}`,
      `sales.deleteMany ${String(tenantId)}`,
      'sales.insertMany 2',
    ]);
  });
});

import { PassThrough } from 'stream';
import { Types, mongo } from 'mongoose';
import type { Connection } from 'mongoose';
import { strFromU8, unzipSync } from 'fflate';
import { BackupService, backupFileName, tenantCollections } from './backup.service';

const { EJSON } = mongo.BSON;

const model = (collectionName: string, tenantRequired: boolean | null) => ({
  schema: {
    path: (p: string) =>
      p === 'tenantId' && tenantRequired !== null ? { isRequired: tenantRequired } : undefined,
  },
  collection: { collectionName },
});

function fakeConnection(
  data: Record<string, Array<Record<string, unknown>>>,
  tenant: Record<string, unknown>,
) {
  const filters: Array<{ name: string; filter: unknown }> = [];
  const connection = {
    models: {
      Sale: model('sales', true),
      Product: model('products', true),
      Subscription: model('subscriptions', true),
      BranchLicense: model('branch_licenses', true),
      ImpersonationLog: model('impersonation_logs', true),
      Permission: model('permissions', false),
      Plan: model('plans', null),
    },
    collection: (name: string) => ({
      findOne: () => Promise.resolve(name === 'tenants' ? tenant : null),
      find: (filter: unknown) => {
        filters.push({ name, filter });
        return (function* () {
          yield* data[name] ?? [];
        })();
      },
    }),
  } as unknown as Connection;
  return { connection, filters };
}

async function runBackup(service: BackupService, tenantId: string) {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (c: Buffer) => chunks.push(c));
  const finished = new Promise((resolve) => out.on('end', resolve));
  const manifest = await service.write(tenantId, out);
  await finished;
  return { manifest, files: unzipSync(new Uint8Array(Buffer.concat(chunks))) };
}

describe('BackupService', () => {
  const tenantId = new Types.ObjectId();

  it('backs up every collection with a required tenantId, plus permissions, but not the platform ones', () => {
    const { connection } = fakeConnection({}, {});
    expect(tenantCollections(connection)).toEqual(['permissions', 'products', 'sales']);
  });

  it('writes a zip with a manifest whose counts match, reading only this tenant', async () => {
    const tenant = { _id: tenantId, name: 'Pharma X' };
    const sales = [
      {
        _id: new Types.ObjectId(),
        tenantId,
        saleDate: new Date('2026-12-01T10:00:00Z'),
        stamp: new mongo.Binary(Buffer.from([1, 2, 3])),
      },
      { _id: new Types.ObjectId(), tenantId, saleDate: new Date('2026-12-02T10:00:00Z') },
    ];
    const { connection, filters } = fakeConnection(
      { sales, products: [{ _id: new Types.ObjectId(), tenantId }] },
      tenant,
    );
    const { manifest, files } = await runBackup(new BackupService(connection), String(tenantId));

    expect(manifest.collections).toEqual({ permissions: 0, products: 1, sales: 2 });
    expect(Object.keys(files).sort()).toEqual([
      'manifest.json',
      'permissions.ndjson',
      'products.ndjson',
      'sales.ndjson',
      'tenant.json',
    ]);
    expect(JSON.parse(strFromU8(files['manifest.json']))).toMatchObject({
      formatVersion: 1,
      tenantId: String(tenantId),
      tenantName: 'Pharma X',
    });
    for (const f of filters)
      expect((f.filter as { tenantId: Types.ObjectId }).tenantId.equals(tenantId)).toBe(true);

    // ObjectIds, dates and binary images come back as the same types.
    const restored = strFromU8(files['sales.ndjson'])
      .split('\n')
      .filter(Boolean)
      .map((line) => EJSON.parse(line, { relaxed: false }) as Record<string, unknown>);
    expect(restored).toHaveLength(2);
    expect((restored[0]._id as Types.ObjectId).equals(sales[0]._id)).toBe(true);
    expect(restored[0].saleDate).toEqual(sales[0].saleDate);
    expect(Buffer.from((restored[0].stamp as mongo.Binary).buffer)).toEqual(Buffer.from([1, 2, 3]));
  });

  it('names the file after the company and the Pakistan date and time', () => {
    expect(backupFileName('Pharma X Distributors', new Date('2026-12-24T05:30:00Z'))).toBe(
      'medicore-backup-pharma-x-distributors-2026-12-24_1030.zip',
    );
  });
});

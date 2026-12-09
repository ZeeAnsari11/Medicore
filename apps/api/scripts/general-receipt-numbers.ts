/**
 * Number existing General Receipts (entries made with the New Receipt button) 1, 2, 3, ... per branch, in creation order.
 *
 *   DRY RUN (default, writes nothing):  npm run migrate:general-receipt-numbers
 *   APPLY:                              npm run migrate:general-receipt-numbers -- --apply
 *
 * Each receipt gets `receiptNumber` and the entry number "Receipt #n", so receipts no longer take numbers from the shared
 * journal sequence. The per-branch `general-receipt` counters are raised to the last number used, and the shared
 * `journal` counter is set back to the highest number still used by another entry. Receipts that already have a
 * number are left alone, so re-running changes nothing. Run it while nobody is saving entries, after taking a
 * `mongodump` of `journal_entries` and `counters`.
 *
 * Refuses a non-local database unless `--allow-remote` is passed, so a stray MONGO_URI cannot hit production.
 */
import { NestFactory } from '@nestjs/core';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { JournalEntrySourceType } from '@medicore/shared-types';
import { AppModule } from '../src/app.module';

const isLocal = (uri: string) => !uri.startsWith('mongodb+srv:') && /^mongodb:\/\/([^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?[/,?]/.test(uri);

async function main() {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/medicore_dev?replicaSet=rs0';
  if (!isLocal(uri) && !process.argv.includes('--allow-remote')) {
    console.error('Refusing to run against a non-local database. Pass --allow-remote if that is intended.');
    process.exit(1);
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const connection = app.get<Connection>(getConnectionToken());
  const entries = connection.collection('journal_entries');
  const counters = connection.collection('counters');
  console.log(apply ? 'APPLY' : 'DRY RUN');

  const tenantIds = await entries.distinct('tenantId', { sourceType: JournalEntrySourceType.MANUAL });
  let numbered = 0;
  for (const tenantId of tenantIds) {
    const receipts = await entries
      .find({ tenantId, sourceType: JournalEntrySourceType.MANUAL })
      .sort({ createdAt: 1, _id: 1 })
      .toArray();
    const last = new Map<string, number>();
    for (const r of receipts) if (r.receiptNumber) last.set(String(r.branchId), Math.max(last.get(String(r.branchId)) ?? 0, r.receiptNumber));
    const session = connection.startSession();
    const s = await session;
    try {
      await s.withTransaction(async () => {
        for (const r of receipts) {
          if (r.receiptNumber) continue;
          const key = String(r.branchId);
          const n = (last.get(key) ?? 0) + 1;
          last.set(key, n);
          numbered += 1;
          console.log(`${apply ? 'DO  ' : 'PLAN'} tenant ${tenantId} branch ${key}: ${r.entryNumber} -> Receipt #${n}`);
          if (apply) await entries.updateOne({ _id: r._id }, { $set: { receiptNumber: n, entryNumber: `Receipt #${n}` } }, { session: s });
        }
        if (!apply) return;
        for (const [branchId, seq] of last) {
          const branch = receipts.find((r) => String(r.branchId) === branchId)!.branchId;
          await counters.updateOne(
            { tenantId, branchId: branch, type: 'general-receipt' },
            { $max: { seq }, $setOnInsert: { createdAt: new Date() } },
            { upsert: true, session: s },
          );
        }
        const numeric = await entries
          .find({ tenantId, entryNumber: { $regex: /^\d+$/ } })
          .project({ entryNumber: 1 })
          .toArray();
        const highest = Math.max(0, ...numeric.map((e) => Number(e.entryNumber)));
        await counters.updateOne({ tenantId, branchId: null, type: 'journal' }, { $set: { seq: highest } }, { session: s });
      });
    } finally {
      await s.endSession();
    }
  }
  console.log({ numbered });
  await app.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

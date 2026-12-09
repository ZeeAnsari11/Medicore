/**
 * Post the cash entry (Dr Cash, Cr Bonus Claimed / Discount Claimed) for claims marked before claims posted entries.
 *
 *   DRY RUN (default, writes nothing):  npm run migrate:claim-journal-entries
 *   APPLY:                              npm run migrate:claim-journal-entries -- --apply
 *
 * A claim's entry is numbered by its claim id (Bonus Claim #4, Discount Claim #3), not by the shared journal sequence. Entries made before
 * that get renumbered, and the shared counter is then set back to the highest number still in use, so the numbers the
 * claims had taken are handed out again. Run it while nobody is saving entries.
 *
 * Each entry is dated at the claim's creation time and split by the branch of the sales the claim covers, exactly as a
 * new claim is. A claim that already has an entry (same source type and claim id) is skipped, so re-running changes
 * nothing. Take a `mongodump` of `journal_entries`, `accounts` and `counters` before applying.
 *
 * Refuses a non-local database unless `--allow-remote` is passed, so a stray MONGO_URI cannot hit production.
 */
import { NestFactory } from '@nestjs/core';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { Connection, Model } from 'mongoose';
import { JournalEntrySourceType } from '@medicore/shared-types';
import { AppModule } from '../src/app.module';
import { AccountingPostingService } from '../src/modules/accounting/accounting-posting.service';
import { amountsByBranch } from '../src/modules/reports/claim-posting';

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
  const posting = app.get(AccountingPostingService);
  const saleModel = app.get<Model<never>>(getModelToken('Sale'));
  const entries = connection.collection('journal_entries');
  console.log(apply ? 'APPLY' : 'DRY RUN');

  const kinds = [
    { kind: 'BONUS' as const, collection: 'bonus_claims', sourceType: JournalEntrySourceType.BONUS_CLAIM, amount: (i: { quantity: number; cp?: number }) => i.quantity * (i.cp ?? 0) },
    { kind: 'DISCOUNT' as const, collection: 'discount_claims', sourceType: JournalEntrySourceType.DISCOUNT_CLAIM, amount: (i: { amount?: number }) => i.amount ?? 0 },
  ];
  let posted = 0;
  for (const k of kinds) {
    const claims = await connection.collection(k.collection).find({}).sort({ createdAt: 1 }).toArray();
    for (const claim of claims) {
      const done = await entries.countDocuments({ tenantId: claim.tenantId, sourceType: k.sourceType, sourceId: String(claim._id) });
      if (done > 0) continue;
      const tenantId = String(claim.tenantId);
      const lines = (claim.items as Array<{ saleId: string }>).map((i) => ({ saleId: i.saleId, amount: k.amount(i as never) }));
      const session = await connection.startSession();
      try {
        await session.withTransaction(async () => {
          const byBranch = await amountsByBranch(saleModel as never, tenantId, lines, session);
          for (const [branchId, amount] of byBranch) {
            console.log(`${apply ? 'DO  ' : 'PLAN'} ${k.kind} claim #${claim.claimNumber} tenant ${tenantId} branch ${branchId}: ${amount}`);
            if (!apply) continue;
            await posting.postClaimEntry({
              tenantId,
              branchId,
              kind: k.kind,
              claimId: String(claim._id),
              claimNumber: claim.claimNumber,
              manufacturerName: claim.manufacturerName,
              amount,
              entryDate: claim.createdAt,
              createdBy: String(claim.createdBy),
              session,
            });
            posted += 1;
          }
        });
      } finally {
        await session.endSession();
      }
    }
  }
  // Claim entries made earlier carry shared-sequence numbers: relabel them by claim id.
  let renumbered = 0;
  for (const k of kinds) {
    const prefix = k.kind === 'BONUS' ? 'Bonus Claim #' : 'Discount Claim #';
    const claims = new Map((await connection.collection(k.collection).find({}).project({ claimNumber: 1 }).toArray()).map((c) => [String(c._id), c.claimNumber as number]));
    const stale = await entries.find({ sourceType: k.sourceType, entryNumber: { $not: new RegExp(`^${prefix}\\d+$`) } }).toArray();
    for (const e of stale) {
      const claimNumber = claims.get(String(e.sourceId));
      if (claimNumber === undefined) continue;
      console.log(`${apply ? 'DO  ' : 'PLAN'} entry ${e.entryNumber} -> ${prefix}${claimNumber}`);
      if (apply) await entries.updateOne({ _id: e._id }, { $set: { entryNumber: `${prefix}${claimNumber}` } });
      renumbered += 1;
    }
  }

  // Hand back the numbers the claim entries had taken: the counter returns to the highest number still in use.
  const counters = connection.collection('counters');
  const tenants = await entries.distinct('tenantId');
  for (const tenantId of tenants) {
    const [top] = await entries
      .aggregate<{ max: number }>([
        { $match: { tenantId, entryNumber: { $regex: /^\d+$/ } } },
        { $group: { _id: null, max: { $max: { $toInt: '$entryNumber' } } } },
      ])
      .toArray();
    const counter = await counters.findOne({ tenantId, branchId: null, type: 'journal' });
    if (!top || !counter || counter.seq <= top.max) continue;
    console.log(`${apply ? 'DO  ' : 'PLAN'} tenant ${tenantId}: journal counter ${counter.seq} -> ${top.max}`);
    if (apply) await counters.updateOne({ _id: counter._id }, { $set: { seq: top.max } });
  }
  console.log({ entriesPosted: posted, entriesRenumbered: renumbered });
  await app.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

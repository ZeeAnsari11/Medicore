/**
 * Bring old purchase invoices into line with what their stock cost: a purchase's total becomes the sum of its batches'
 * cost (units x batch cost), the way a new purchase is saved now (the branch percentage comes off a TP line that has no
 * Disc %). The ledger entry is rewritten in place, so Accounts Payable and Inventory both move by the difference.
 *
 *   DRY RUN (default, writes nothing):  npm run migrate:purchase-batch-cost-totals
 *   APPLY:                              npm run migrate:purchase-batch-cost-totals -- --apply
 *
 * Only a RECEIVED purchase with no payment, no advance, no return and no tax is changed; the others are listed and left
 * alone (changing their total would move a balance somebody already settled). Re-running changes nothing: a purchase whose
 * total already matches its batches is skipped. Take a `mongodump` of `purchases` and `journal_entries` before applying.
 *
 * Refuses a non-local database unless `--allow-remote` is passed, so a stray MONGO_URI cannot hit production.
 */
import { NestFactory } from '@nestjs/core';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { Connection, Model } from 'mongoose';
import { AppModule } from '../src/app.module';
import { runWithoutTenantScope } from '../src/common/tenancy/tenant-context';
import { AccountingPostingService } from '../src/modules/accounting/accounting-posting.service';

const isLocal = (uri: string) => !uri.startsWith('mongodb+srv:') && /^mongodb:\/\/([^@/]*@)?(localhost|127\.0\.0\.1|\[::1\])(:\d+)?[/,?]/.test(uri);
const round2 = (n: number) => Math.round(n * 100) / 100;
const whole = (n: number) => Math.sign(n) * Math.round(Math.abs(n));

interface PurchaseItemRow {
  quantity: number;
  bonusQuantity?: number;
  purchasePrice: number;
  discountPercent?: number;
  lineTotal: number;
  batchId?: string;
}
interface PurchaseRow {
  _id: unknown;
  tenantId: unknown;
  branchId: unknown;
  purchaseNumber?: string;
  purchaseDate: Date;
  vendorId: unknown;
  items: PurchaseItemRow[];
  subtotal: number;
  taxTotal?: number;
  grandTotal: number;
  amountPaid?: number;
  advanceApplied?: number;
  returnedTotal?: number;
  createdBy?: unknown;
}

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
  const purchaseModel = app.get<Model<PurchaseRow>>(getModelToken('Purchase'));
  const batchModel = app.get<Model<{ purchasePrice: number }>>(getModelToken('Batch'));
  console.log(apply ? 'APPLY' : 'DRY RUN');

  let changed = 0;
  let skipped = 0;
  let totalDiff = 0;
  const purchases = (await purchaseModel.find({ status: 'RECEIVED' }).lean()) as unknown as PurchaseRow[];
  for (const purchase of purchases) {
    const name = purchase.purchaseNumber ?? String(purchase._id);
    const batches = await batchModel.find({ _id: { $in: purchase.items.map((i) => i.batchId).filter(Boolean) as never[] } }).lean();
    const costOf = new Map(batches.map((b) => [String(b._id), b.purchasePrice ?? 0]));
    if (purchase.items.some((i) => !i.batchId || !costOf.has(i.batchId))) {
      console.log(`SKIP purchase ${name}: a line has no batch to take its cost from`);
      skipped += 1;
      continue;
    }
    const items = purchase.items.map((i) => {
      const received = i.quantity + (i.bonusQuantity ?? 0);
      const value = round2(received * (costOf.get(i.batchId!) ?? 0));
      const gross = i.quantity * i.purchasePrice;
      return { ...i, lineTotal: value, discountPercent: gross > 0 ? round2((1 - value / gross) * 100) : i.discountPercent };
    });
    const total = whole(items.reduce((sum, i) => sum + i.lineTotal, 0));
    if (Math.abs(total - purchase.grandTotal) < 0.5) continue;
    const settled = (purchase.amountPaid ?? 0) > 0 || (purchase.advanceApplied ?? 0) > 0 || (purchase.returnedTotal ?? 0) > 0 || (purchase.taxTotal ?? 0) > 0;
    if (settled) {
      console.log(`SKIP purchase ${name}: total ${purchase.grandTotal} would be ${total}, but it has a payment, advance, return or tax; change it by hand`);
      skipped += 1;
      continue;
    }
    console.log(`${apply ? 'DO  ' : 'PLAN'} purchase ${name}: total ${purchase.grandTotal} -> ${total}`);
    totalDiff += total - purchase.grandTotal;
    if (!apply) continue;
    const session = await connection.startSession();
    try {
      await session.withTransaction(async () => {
        await purchaseModel.updateOne(
          { _id: purchase._id as never },
          { $set: { items, grandTotal: total, discountTotal: round2(purchase.subtotal - total) } },
          { session },
        );
        await posting.editPurchaseEntryInPlace({
          tenantId: String(purchase.tenantId),
          branchId: String(purchase.branchId),
          purchaseId: String(purchase._id),
          purchaseDate: purchase.purchaseDate,
          vendorId: String(purchase.vendorId),
          grandTotal: total,
          amountPaid: 0,
          createdBy: String(purchase.createdBy ?? ''),
          session,
        });
      });
      changed += 1;
    } finally {
      await session.endSession();
    }
  }

  console.log(`${apply ? `Changed ${changed}` : 'Would change the purchases above'}; net change in payables ${totalDiff.toFixed(2)}; skipped ${skipped}.`);
  await app.close();
}

runWithoutTenantScope(main).catch((err) => {
  console.error(err);
  process.exit(1);
});

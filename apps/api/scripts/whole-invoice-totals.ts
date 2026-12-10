/**
 * Make the grand total of every old sale and purchase a whole amount (1,012.20 becomes 1,012) and bring its ledger entry
 * into line, the way a new invoice is saved now. Also rounds each sale's saved "previous balance".
 *
 *   DRY RUN (default, writes nothing):  npm run migrate:whole-invoice-totals
 *   APPLY:                              npm run migrate:whole-invoice-totals -- --apply
 *
 * Only an invoice with no payment, no advance and no return against it is changed: its ledger entry is rewritten in place
 * (same entry, same number), exactly as saving an edit does, so the receivable or payable and the revenue or stock move
 * by the rounding amount and the entry still balances. An invoice that already has a payment or return is listed and left
 * alone (changing its total would move a balance somebody already settled): fix those by hand if they matter.
 *
 * Re-running changes nothing: an invoice whose total is already whole is skipped. Take a `mongodump` of `sales`,
 * `purchases` and `journal_entries` before applying.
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
const whole = (n: number) => Math.sign(n) * Math.round(Math.abs(n));
const isWhole = (n: number) => Math.abs(n - Math.round(n)) < 1e-9;

interface SaleRow {
  _id: unknown;
  tenantId: unknown;
  branchId: unknown;
  invoiceNumber?: string;
  status?: string;
  saleDate: Date;
  customerId?: unknown;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  amountPaid?: number;
  advanceApplied?: number;
  returnedTotal?: number;
  previousBalance?: number;
  createdBy?: unknown;
  items: Array<{ productId: unknown; batchAllocations?: Array<{ batchId: unknown; quantity: number }>; bonusAllocations?: Array<{ batchId: unknown; quantity: number }> }>;
}

interface PurchaseRow {
  _id: unknown;
  tenantId: unknown;
  branchId: unknown;
  purchaseNumber?: string;
  status?: string;
  purchaseDate: Date;
  vendorId: unknown;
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
  const saleModel = app.get<Model<SaleRow>>(getModelToken('Sale'));
  const purchaseModel = app.get<Model<PurchaseRow>>(getModelToken('Purchase'));
  console.log(apply ? 'APPLY' : 'DRY RUN');

  let changed = 0;
  let skipped = 0;

  const sales = (await saleModel.find({ status: { $ne: 'PENDING' } }).lean()) as unknown as SaleRow[];
  for (const sale of sales) {
    const total = whole(sale.grandTotal);
    const needsTotal = !isWhole(sale.grandTotal);
    const needsPrevious = sale.previousBalance !== undefined && sale.previousBalance !== null && !isWhole(sale.previousBalance);
    if (!needsTotal && !needsPrevious) continue;
    const settled = (sale.amountPaid ?? 0) > 0 || (sale.advanceApplied ?? 0) > 0 || (sale.returnedTotal ?? 0) > 0;
    if (needsTotal && settled) {
      console.log(`SKIP sale ${sale.invoiceNumber ?? sale._id}: total ${sale.grandTotal} has a payment, advance or return against it; change it by hand`);
      skipped += 1;
      continue;
    }
    console.log(`${apply ? 'DO  ' : 'PLAN'} sale ${sale.invoiceNumber ?? sale._id}: total ${sale.grandTotal} -> ${total}${needsPrevious ? `, previous balance ${sale.previousBalance} -> ${whole(sale.previousBalance!)}` : ''}`);
    if (!apply) continue;
    const session = await connection.startSession();
    try {
      await session.withTransaction(async () => {
        const set: Record<string, number> = {};
        if (needsTotal) set.grandTotal = total;
        if (needsPrevious) set.previousBalance = whole(sale.previousBalance!);
        await saleModel.updateOne({ _id: sale._id as never }, { $set: set }, { session });
        if (needsTotal) {
          await posting.editSaleEntryInPlace({
            tenantId: String(sale.tenantId),
            branchId: String(sale.branchId),
            saleId: String(sale._id),
            saleDate: sale.saleDate,
            customerId: sale.customerId ? String(sale.customerId) : undefined,
            subtotal: sale.subtotal,
            discountTotal: sale.discountTotal,
            taxTotal: sale.taxTotal,
            grandTotal: total,
            amountPaid: 0,
            items: sale.items.map((i) => ({
              productId: String(i.productId),
              batchAllocations: [...(i.batchAllocations ?? []), ...(i.bonusAllocations ?? [])].map((a) => ({ batchId: String(a.batchId), quantity: a.quantity })),
            })),
            createdBy: String(sale.createdBy ?? ''),
            session,
          });
        }
      });
      changed += 1;
    } finally {
      await session.endSession();
    }
  }

  const purchases = (await purchaseModel.find({ status: 'RECEIVED' }).lean()) as unknown as PurchaseRow[];
  for (const purchase of purchases) {
    if (isWhole(purchase.grandTotal)) continue;
    const total = whole(purchase.grandTotal);
    const settled = (purchase.amountPaid ?? 0) > 0 || (purchase.advanceApplied ?? 0) > 0 || (purchase.returnedTotal ?? 0) > 0;
    if (settled) {
      console.log(`SKIP purchase ${purchase.purchaseNumber ?? purchase._id}: total ${purchase.grandTotal} has a payment, advance or return against it; change it by hand`);
      skipped += 1;
      continue;
    }
    console.log(`${apply ? 'DO  ' : 'PLAN'} purchase ${purchase.purchaseNumber ?? purchase._id}: total ${purchase.grandTotal} -> ${total}`);
    if (!apply) continue;
    const session = await connection.startSession();
    try {
      await session.withTransaction(async () => {
        await purchaseModel.updateOne({ _id: purchase._id as never }, { $set: { grandTotal: total } }, { session });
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

  console.log(`${apply ? 'Changed' : 'Would change'} ${apply ? changed : 'the invoices above'}; skipped ${skipped} that already have money against them.`);
  await app.close();
}

runWithoutTenantScope(main).catch((err) => {
  console.error(err);
  process.exit(1);
});

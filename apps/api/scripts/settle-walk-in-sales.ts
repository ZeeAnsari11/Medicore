/**
 * Mark every unpaid walk-in sale as paid in cash, the way recording a payment does (Dr Cash, Cr Accounts Receivable and the
 * invoice's paid amount), so the ledger, the cash balance and the invoice agree.
 *
 *   DRY RUN (default, writes nothing):  npm run migrate:settle-walk-in-sales
 *   APPLY:                              npm run migrate:settle-walk-in-sales -- --apply
 *
 * A walk-in customer pays in full, so what the migration found owing on walk-in invoices is settled in cash on the day it
 * is run. This assumes the money was collected: it raises the cash balance by the total. Take a `mongodump` of `sales`,
 * `journal_entries` and `payments` before applying. Re-running does nothing once they are paid.
 *
 * Refuses a non-local database unless `--allow-remote` is passed, so a stray MONGO_URI cannot hit production.
 */
import { NestFactory } from '@nestjs/core';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { PaymentMethod, PaymentStatus } from '@medicore/shared-types';
import { AppModule } from '../src/app.module';
import { SalesService } from '../src/modules/sales/sales.service';
import { runWithoutTenantScope } from '../src/common/tenancy/tenant-context';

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
  const sales = app.get(SalesService);
  console.log(apply ? 'APPLY' : 'DRY RUN');

  const walkIns = await connection.collection('customers').find({ isWalkIn: true }).toArray();
  let total = 0;
  for (const walkIn of walkIns) {
    const owing = await connection
      .collection('sales')
      .find({ tenantId: walkIn.tenantId, customerId: walkIn._id, status: { $ne: 'PENDING' }, deletedAt: null })
      .sort({ saleDate: 1 })
      .toArray();
    for (const sale of owing) {
      const due = Math.round((sale.grandTotal - (sale.returnedTotal ?? 0) - ((sale.amountPaid ?? 0) - (sale.refundedTotal ?? 0))) * 100) / 100;
      if (due <= 0.01) continue;
      total += due;
      console.log(`${apply ? 'DO  ' : 'PLAN'} invoice ${sale.invoiceNumber ?? sale._id}: pay ${due.toFixed(2)} in cash`);
      if (!apply) continue;
      await runWithoutTenantScope(() =>
        sales.updatePayment(String(sale.tenantId), null, String(sale.createdBy), String(sale._id), {
          amountPaid: (sale.amountPaid ?? 0) + due,
          paymentStatus: PaymentStatus.PAID,
          method: PaymentMethod.CASH,
          reference: 'Walk-in settled',
        } as never),
      );
    }
  }
  console.log(`${apply ? 'Settled' : 'Would settle'} ${total.toFixed(2)} in total`);
  await app.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

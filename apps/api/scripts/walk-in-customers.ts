/**
 * Give every branch its walk-in customer and move the old "no customer" sales onto it, so every receivable line has a
 * customer and the Customer Ledger adds up to the same total as Accounts Receivable.
 *
 *   DRY RUN (default, writes nothing):  npm run migrate:walk-in-customers
 *   APPLY:                              npm run migrate:walk-in-customers -- --apply
 *
 * Per branch it (1) creates the walk-in customer if the branch has none, (2) sets it as the customer of every sale of the
 * branch that has no customer, and (3) puts it on every receivable (Accounts Receivable) journal line of the branch that
 * has no customer, which is what unpaid or part-paid walk-in sales and their payments left behind.
 *
 * A walk-in customer must pay in full, so any walk-in sale that still owes money is listed (WALK-IN OWES): collect it or
 * write it off by hand. Re-running changes nothing once everything is moved. Take a `mongodump` of `customers`, `sales`
 * and `journal_entries` before applying.
 *
 * Refuses a non-local database unless `--allow-remote` is passed, so a stray MONGO_URI cannot hit production.
 */
import { NestFactory } from '@nestjs/core';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { Connection, Model } from 'mongoose';
import { AppModule } from '../src/app.module';
import type { CustomerDocument } from '../src/modules/customers/schemas/customer.schema';
import { runWithoutTenantScope } from '../src/common/tenancy/tenant-context';
import { ensureWalkInCustomer } from '../src/modules/customers/walk-in-customer';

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
  const customerModel = app.get<Model<CustomerDocument>>(getModelToken('Customer'));
  const branches = await connection.collection('branches').find({}).toArray();
  const sales = connection.collection('sales');
  const entries = connection.collection('journal_entries');
  console.log(apply ? 'APPLY' : 'DRY RUN');

  for (const branch of branches) {
    const tenantId = String(branch.tenantId);
    const noCustomer = { tenantId: branch.tenantId, branchId: branch._id, $or: [{ customerId: null }, { customerId: '' }, { customerId: { $exists: false } }] };
    const saleCount = await sales.countDocuments(noCustomer);
    const hasWalkIn = (await connection.collection('customers').countDocuments({ tenantId: branch.tenantId, branchId: branch._id, isWalkIn: true })) > 0;
    const ar = await connection.collection('accounts').findOne({ tenantId: branch.tenantId, systemKey: 'ACCOUNTS_RECEIVABLE' });
    const arFilter = ar
      ? { tenantId: branch.tenantId, branchId: branch._id, lines: { $elemMatch: { accountId: String(ar._id), $or: [{ partyId: null }, { partyId: { $exists: false } }] } } }
      : null;
    const arEntries = arFilter ? await entries.countDocuments(arFilter) : 0;
    console.log(`${apply ? 'DO  ' : 'PLAN'} branch ${branch.name}: ${hasWalkIn ? 'has' : 'create'} walk-in customer; ${saleCount} sales and ${arEntries} entries to move`);

    const owing = await sales
      .find({ ...noCustomer, $expr: { $gt: [{ $subtract: ['$grandTotal', { $add: [{ $ifNull: ['$returnedTotal', 0] }, { $ifNull: ['$amountPaid', 0] }] }] }, 0.01] } })
      .toArray();
    for (const s of owing) {
      const due = s.grandTotal - (s.returnedTotal ?? 0) - (s.amountPaid ?? 0);
      console.log(`  WALK-IN OWES invoice ${s.invoiceNumber ?? s._id}: ${due.toFixed(2)}`);
    }
    if (!apply) continue;

    const walkIn = await runWithoutTenantScope(() => ensureWalkInCustomer(customerModel, tenantId, String(branch._id)));
    await sales.updateMany(noCustomer, { $set: { customerId: walkIn.id } });
    if (arFilter) {
      await entries.updateMany(
        arFilter,
        { $set: { 'lines.$[l].partyType': 'CUSTOMER', 'lines.$[l].partyId': walkIn.id } },
        { arrayFilters: [{ 'l.accountId': String(ar!._id), $or: [{ 'l.partyId': null }, { 'l.partyId': { $exists: false } }] }] },
      );
    }
  }
  await app.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

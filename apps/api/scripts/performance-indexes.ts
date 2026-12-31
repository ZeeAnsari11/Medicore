/**
 * Creates the date-only indexes that "All branches" views and reports use. The schemas declare them too, but the
 * Vercel deployment runs with autoIndex off, so a database that is already live needs them created once.
 *
 *   pnpm migrate:performance-indexes
 *
 * Safe to repeat: createIndex does nothing when the index exists. On a large collection the build takes a while but
 * does not block reads or writes.
 */
import mongoose from 'mongoose';

const MONGO_URI = process.env.MONGO_URI ?? 'mongodb://127.0.0.1:27017/medicore_dev?replicaSet=rs0';

const INDEXES: Array<{ collection: string; key: Record<string, 1 | -1> }> = [
  { collection: 'sales', key: { tenantId: 1, saleDate: -1 } },
  { collection: 'purchases', key: { tenantId: 1, purchaseDate: -1 } },
  { collection: 'purchases', key: { tenantId: 1, 'items.productId': 1 } },
  { collection: 'journal_entries', key: { tenantId: 1, entryDate: -1 } },
  { collection: 'payments', key: { tenantId: 1, paymentDate: -1 } },
  { collection: 'stock_movements', key: { tenantId: 1, createdAt: -1 } },
];

async function main() {
  await mongoose.connect(MONGO_URI);
  const db = mongoose.connection.db!;
  for (const { collection, key } of INDEXES) {
    const name = await db.collection(collection).createIndex(key);
    console.log(`${collection}: ${name}`);
  }
  await mongoose.disconnect();
}

void main();

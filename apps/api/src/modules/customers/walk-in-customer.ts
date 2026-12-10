import { Types } from 'mongoose';
import type { ClientSession, Model } from 'mongoose';
import type { CustomerDocument } from './schemas/customer.schema';

export const WALK_IN_NAME = 'Walk-in Customer';

/**
 * The branch's one walk-in customer: made with the branch, used when a sale names no customer, and always paid in full,
 * so every receivable line belongs to a customer and the ledger adds up. Found or created; safe to call concurrently.
 */
export async function ensureWalkInCustomer(
  customerModel: Model<CustomerDocument>,
  tenantId: string,
  branchId: string,
  session?: ClientSession,
): Promise<CustomerDocument> {
  const where = { tenantId: new Types.ObjectId(tenantId), branchId: new Types.ObjectId(branchId), isWalkIn: true };
  const existing = await customerModel.findOne(where).session(session ?? null);
  if (existing) return existing;
  try {
    const [created] = await customerModel.create(
      [{ ...where, name: WALK_IN_NAME, isDealer: false, showOutstandingOnInvoice: false, totalDue: 0 }],
      { session },
    );
    return created;
  } catch (err) {
    // Two requests creating it at once: the loser reads the winner's.
    if ((err as { code?: number }).code === 11000) {
      const winner = await customerModel.findOne(where).session(session ?? null);
      if (winner) return winner;
    }
    throw err;
  }
}

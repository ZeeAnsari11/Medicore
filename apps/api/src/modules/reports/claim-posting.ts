import { Model, Types, type ClientSession } from 'mongoose';
import { SaleDocument } from '../sales/schemas/sale.schema';

/** A claim has no branch of its own: split its amounts by the branch of the sale each line came from. */
export async function amountsByBranch(
  saleModel: Model<SaleDocument>,
  tenantId: string,
  lines: Array<{ saleId: string; amount: number }>,
  session: ClientSession,
): Promise<Map<string, number>> {
  const sales = await saleModel
    .find({ _id: { $in: [...new Set(lines.map((l) => l.saleId))] }, tenantId: new Types.ObjectId(tenantId) })
    .select('_id branchId')
    .session(session)
    .lean();
  const branchOf = new Map(sales.map((s) => [String(s._id), String(s.branchId)]));
  const out = new Map<string, number>();
  for (const l of lines) {
    const branchId = branchOf.get(l.saleId);
    if (branchId) out.set(branchId, (out.get(branchId) ?? 0) + l.amount);
  }
  return out;
}

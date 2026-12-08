import { Model, PipelineStage, Types } from 'mongoose';
import type { DiscountClaimDocument } from './discount-claim.schema';

/** Claimed discount of one (product, batch, customer, order booker), by the date of the sale that gave it. */
export interface ClaimedDiscountRow {
  _id: { p: Types.ObjectId; b: string; c: string | null; o: Types.ObjectId | null };
  qty: number;
  amount: number;
  ob: string | null;
}

/**
 * Claimed discount lines whose sale matches `saleMatch` (the same filter the reports use for sales), so a claim lands in
 * the period of the sale that gave the discount. Only the sale decides the period, branch and customer.
 */
export function claimedDiscountRows(
  claimModel: Model<DiscountClaimDocument>,
  tenantOid: Types.ObjectId,
  saleMatch: Record<string, unknown>,
  productStage: PipelineStage[] = [],
): Promise<ClaimedDiscountRow[]> {
  return claimModel.aggregate<ClaimedDiscountRow>([
    { $match: { tenantId: tenantOid } },
    { $unwind: '$items' },
    ...productStage,
    {
      $lookup: {
        from: 'sales',
        localField: 'items.saleId',
        foreignField: '_id',
        pipeline: [{ $match: saleMatch }, { $project: { customerId: 1, orderBookerId: 1, orderBookerName: 1 } }],
        as: 'sale',
      },
    },
    { $unwind: '$sale' },
    {
      $group: {
        _id: {
          p: '$items.productId',
          b: '$items.batchId',
          c: { $ifNull: ['$sale.customerId', null] },
          o: { $ifNull: ['$sale.orderBookerId', null] },
        },
        qty: { $sum: '$items.quantity' },
        amount: { $sum: '$items.amount' },
        ob: { $first: '$sale.orderBookerName' },
      },
    },
  ]);
}

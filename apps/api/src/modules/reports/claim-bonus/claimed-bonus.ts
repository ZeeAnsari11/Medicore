import { Model, PipelineStage, Types } from 'mongoose';
import type { BonusClaimDocument } from './bonus-claim.schema';

/** Bonus units of one (product, batch, customer, order booker) that were marked as claimed, by the sale's own date. */
export interface ClaimedBonusRow {
  _id: { p: Types.ObjectId; b: string; c: string | null; o: Types.ObjectId | null };
  qty: number;
  ob: string | null;
}

/**
 * Claimed bonus lines whose sale matches `saleMatch` (the same filter the reports use for sales), so a claim lands in
 * the period of the sale that gave the bonus. Only the sale decides the period, branch and customer.
 */
export function claimedBonusRows(
  claimModel: Model<BonusClaimDocument>,
  tenantOid: Types.ObjectId,
  saleMatch: Record<string, unknown>,
  productStage: PipelineStage[] = [],
): Promise<ClaimedBonusRow[]> {
  return claimModel.aggregate<ClaimedBonusRow>([
    { $match: { tenantId: tenantOid } },
    { $unwind: '$items' },
    ...productStage,
    {
      $lookup: {
        from: 'sales',
        localField: 'items.saleId',
        foreignField: '_id',
        pipeline: [
          { $match: saleMatch },
          { $project: { customerId: 1, orderBookerId: 1, orderBookerName: 1 } },
        ],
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
        ob: { $first: '$sale.orderBookerName' },
      },
    },
  ]);
}

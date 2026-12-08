import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import type { ClaimTotals } from '@medicore/shared-types';
import { Sale, SaleDocument } from '../../sales/schemas/sale.schema';
import { BonusClaim, BonusClaimDocument } from '../claim-bonus/bonus-claim.schema';
import { DiscountClaim, DiscountClaimDocument } from '../claim-discount/discount-claim.schema';
import { karachiDayEnd, karachiDayStart } from '../ssr/tz';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Totals of bonus and discount marked as claimed, by the day each claim was made (the day the money came back). */
@Injectable()
export class ClaimTotalsService {
  constructor(
    @InjectModel(BonusClaim.name) private readonly bonusModel: Model<BonusClaimDocument>,
    @InjectModel(DiscountClaim.name) private readonly discountModel: Model<DiscountClaimDocument>,
    @InjectModel(Sale.name) private readonly saleModel: Model<SaleDocument>,
  ) {}

  async totals(tenantId: string, branchId: string | null, from?: string, to?: string): Promise<ClaimTotals> {
    const tenantOid = new Types.ObjectId(tenantId);
    const created: Record<string, Date> = {};
    if (from) created.$gte = karachiDayStart(from);
    if (to) created.$lte = karachiDayEnd(to);
    const inRange = Object.keys(created).length ? { createdAt: created } : {};
    // A claim belongs to a branch through the sales it covers.
    const branchStage = (): PipelineStage[] =>
      branchId
        ? [
            {
              $lookup: {
                from: this.saleModel.collection.name,
                localField: 'items.saleId',
                foreignField: '_id',
                pipeline: [{ $match: { branchId: new Types.ObjectId(branchId) } }, { $project: { _id: 1 } }],
                as: 'sale',
              },
            },
            { $unwind: '$sale' },
          ]
        : [];
    const [bonus, discount] = await Promise.all([
      this.bonusModel.aggregate<{ total: number }>([
        { $match: { tenantId: tenantOid, ...inRange } },
        { $unwind: '$items' },
        ...branchStage(),
        { $group: { _id: null, total: { $sum: { $multiply: ['$items.quantity', { $ifNull: ['$items.cp', 0] }] } } } },
      ]),
      this.discountModel.aggregate<{ total: number }>([
        { $match: { tenantId: tenantOid, ...inRange } },
        { $unwind: '$items' },
        ...branchStage(),
        { $group: { _id: null, total: { $sum: '$items.amount' } } },
      ]),
    ]);
    return { bonusClaimed: round2(bonus[0]?.total ?? 0), discountClaimed: round2(discount[0]?.total ?? 0) };
  }
}

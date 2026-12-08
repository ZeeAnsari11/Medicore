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
    const inRange: Record<string, Date> = {};
    if (from) inRange.$gte = karachiDayStart(from);
    if (to) inRange.$lte = karachiDayEnd(to);
    const [inside, before] = await Promise.all([
      this.sum(tenantId, branchId, Object.keys(inRange).length ? inRange : null),
      from ? this.sum(tenantId, branchId, { $lt: karachiDayStart(from) }) : { bonus: 0, discount: 0 },
    ]);
    return { bonusClaimed: inside.bonus, discountClaimed: inside.discount, bonusClaimedBefore: before.bonus, discountClaimedBefore: before.discount };
  }

  /** Bonus (at CP) and discount of the claims made in `created` (any time when null). */
  private async sum(tenantId: string, branchId: string | null, created: Record<string, Date> | null): Promise<{ bonus: number; discount: number }> {
    const tenantOid = new Types.ObjectId(tenantId);
    const when = created ? { createdAt: created } : {};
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
        { $match: { tenantId: tenantOid, ...when } },
        { $unwind: '$items' },
        ...branchStage(),
        { $group: { _id: null, total: { $sum: { $multiply: ['$items.quantity', { $ifNull: ['$items.cp', 0] }] } } } },
      ]),
      this.discountModel.aggregate<{ total: number }>([
        { $match: { tenantId: tenantOid, ...when } },
        { $unwind: '$items' },
        ...branchStage(),
        { $group: { _id: null, total: { $sum: '$items.amount' } } },
      ]),
    ]);
    return { bonus: round2(bonus[0]?.total ?? 0), discount: round2(discount[0]?.total ?? 0) };
  }
}

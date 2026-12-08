import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { v7 as uuidv7 } from 'uuid';

@Schema({ _id: false })
export class DiscountClaimItem {
  /** `${saleId}|${productId}|${batchId}` (see claim-discount-rollup). */
  @Prop({ required: true })
  key: string;

  @Prop({ required: true })
  saleId: string;

  @Prop({ required: true })
  invoiceNumber: string;

  @Prop({ required: true, type: Types.ObjectId })
  productId: Types.ObjectId;

  @Prop({ required: true })
  batchId: string;

  /** Units sold with the discount, net of returns, when the claim was made. */
  @Prop({ required: true, min: 0 })
  quantity: number;

  @Prop({ min: 0 })
  discountPercent?: number;

  /** The discount claimed (kept as it was when claimed). */
  @Prop({ required: true, min: 0 })
  amount: number;
}

export const DiscountClaimItemSchema = SchemaFactory.createForClass(DiscountClaimItem);

export type DiscountClaimDocument = HydratedDocument<DiscountClaim>;

/** Discount claimed from a manufacturer: one claim per manufacturer, numbered across the business. */
@Schema({ timestamps: true, collection: 'discount_claims' })
export class DiscountClaim {
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  @Prop({ required: true, type: Types.ObjectId, ref: 'Tenant', index: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true })
  claimNumber: number;

  @Prop({ type: Types.ObjectId, ref: 'Manufacturer' })
  manufacturerId?: Types.ObjectId;

  @Prop({ required: true, trim: true })
  manufacturerName: string;

  @Prop({ trim: true })
  note?: string;

  @Prop({ type: [DiscountClaimItemSchema], default: [] })
  items: DiscountClaimItem[];

  @Prop({ required: true, type: Types.ObjectId, ref: 'User' })
  createdBy: Types.ObjectId;
}

export const DiscountClaimSchema = SchemaFactory.createForClass(DiscountClaim);
DiscountClaimSchema.index({ tenantId: 1, claimNumber: 1 }, { unique: true });
DiscountClaimSchema.index({ tenantId: 1, 'items.key': 1 });

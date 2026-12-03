import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { v7 as uuidv7 } from 'uuid';

@Schema({ _id: false })
export class BonusClaimItem {
  /** `${saleId}|${productId}|${batchId}` (see claim-bonus-rollup). */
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

  /** Bonus units claimed. */
  @Prop({ required: true, min: 0 })
  quantity: number;

  @Prop({ min: 0 })
  cp?: number;

  @Prop({ min: 0 })
  tp?: number;
}

export const BonusClaimItemSchema = SchemaFactory.createForClass(BonusClaimItem);

export type BonusClaimDocument = HydratedDocument<BonusClaim>;

/** Bonus units claimed from a manufacturer: one claim per manufacturer, numbered across the business. */
@Schema({ timestamps: true, collection: 'bonus_claims' })
export class BonusClaim {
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

  @Prop({ type: [BonusClaimItemSchema], default: [] })
  items: BonusClaimItem[];

  @Prop({ required: true, type: Types.ObjectId, ref: 'User' })
  createdBy: Types.ObjectId;
}

export const BonusClaimSchema = SchemaFactory.createForClass(BonusClaim);
BonusClaimSchema.index({ tenantId: 1, claimNumber: 1 }, { unique: true });
BonusClaimSchema.index({ tenantId: 1, 'items.key': 1 });

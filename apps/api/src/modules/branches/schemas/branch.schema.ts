import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type BranchDocument = HydratedDocument<Branch>;

@Schema({ timestamps: true, collection: 'branches' })
export class Branch {
  @Prop({ required: true, type: Types.ObjectId, ref: 'Tenant', index: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, trim: true, uppercase: true })
  code: string;

  @Prop({ trim: true })
  address?: string;

  @Prop({ trim: true })
  phone?: string;

  @Prop({ required: true, default: false })
  isMain: boolean;

  @Prop({ required: true, default: true })
  isActive: boolean;

  /** Configurations > "Show previous balance on customer invoice": the branch's switch (on by default); new customers start with it, and switching it sets every customer. */
  @Prop({ default: true })
  showPreviousBalance?: boolean;

  /** Configurations > "Calculate CP / TP on %": on by default, 15%. */
  @Prop({ required: true, default: true })
  cpPercentEnabled: boolean;

  @Prop({ required: true, default: 15, min: 0, max: 100 })
  cpPercent: number;

  /** Configurations > "Expiring in X days": the stock filter and expiry warnings; on by default, 30 days. */
  @Prop({ required: true, default: true })
  expiryAlertEnabled: boolean;

  @Prop({ required: true, default: 30, min: 1, max: 365 })
  expiryAlertDays: number;
}

export const BranchSchema = SchemaFactory.createForClass(Branch);

BranchSchema.index({ tenantId: 1, code: 1 }, { unique: true });

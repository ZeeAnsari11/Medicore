import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type BranchLicenseDocument = HydratedDocument<BranchLicense>;

@Schema({ _id: false })
export class LicensePayment {
  @Prop({ required: true, min: 0 })
  amount: number;

  @Prop({ required: true, min: 0 })
  months: number;

  @Prop({ trim: true })
  method?: string;

  @Prop({ trim: true })
  reference?: string;

  @Prop({ required: true })
  paidAt: Date;

  @Prop({ required: true })
  validUntil: Date;
}
const LicensePaymentSchema = SchemaFactory.createForClass(LicensePayment);

/**
 * One license per branch. The branch is stored as `branch` (not `branchId`) on purpose: this is platform billing data,
 * not branch-owned business data, so the branch-scope plugin must not filter it by the caller's branch.
 */
@Schema({ timestamps: true, collection: 'branch_licenses' })
export class BranchLicense {
  @Prop({ required: true, type: Types.ObjectId, ref: 'Tenant', index: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true, type: Types.ObjectId, ref: 'Branch' })
  branch: Types.ObjectId;

  /** Monthly price of this branch, whatever the platform owner agreed with the customer. */
  @Prop({ required: true, default: 0, min: 0 })
  monthlyPrice: number;

  @Prop({ required: true })
  validUntil: Date;

  @Prop({ required: true, default: 5, min: 0, max: 90 })
  graceDays: number;

  @Prop({ required: true, default: false })
  isSuspended: boolean;

  @Prop({ trim: true })
  notes?: string;

  @Prop({ type: [LicensePaymentSchema], default: [] })
  payments: LicensePayment[];
}

export const BranchLicenseSchema = SchemaFactory.createForClass(BranchLicense);
BranchLicenseSchema.index({ tenantId: 1, branch: 1 }, { unique: true });

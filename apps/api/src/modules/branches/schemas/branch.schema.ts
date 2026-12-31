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

  /** Printed in the header of the branch's invoices and receipts. */
  @Prop({ trim: true })
  email?: string;

  /** The branch's drug-sale licence number, printed in the header of its invoices and receipts. */
  @Prop({ trim: true })
  licenseNumber?: string;

  @Prop({ required: true, default: false })
  isMain: boolean;

  @Prop({ required: true, default: true })
  isActive: boolean;

  /** Configurations > "Show previous balance on customer invoice": the branch's switch (on by default); new customers start with it, and switching it sets every customer. */
  @Prop({ default: true })
  showPreviousBalance?: boolean;

  /** Configurations > "Vendor payment mode" (see the shared Branch type). Absent = INVOICE_WISE. */
  @Prop({ enum: ['INVOICE_WISE', 'LUMP_SUM'], default: 'INVOICE_WISE' })
  vendorPaymentMode?: 'INVOICE_WISE' | 'LUMP_SUM';

  /** Configurations > "Make paid PO editable" (see the shared Branch type). Absent = off. */
  @Prop({ default: false })
  allowPaidPurchaseEdit?: boolean;

  /** Configurations > "Sale rate" (see the shared Branch type). Absent = HIGHEST_TP. */
  @Prop({ enum: ['HIGHEST_TP', 'BATCH_WISE'], default: 'HIGHEST_TP' })
  saleRateMode?: 'HIGHEST_TP' | 'BATCH_WISE';

  /** Configurations > "Show Remarks on Sales Invoice": on by default (an absent value means on); see the shared Branch type. */
  @Prop({ default: true })
  showInvoiceRemarks?: boolean;

  /** Standing notes printed on every sale invoice, one paragraph per line (Urdu allowed). */
  @Prop({ trim: true, maxlength: 2000 })
  invoiceNotes?: string;

  /** Standing Remarks (printed after "Remarks:", before the sale's own remarks) and the second note. */
  @Prop({ trim: true, maxlength: 2000 })
  invoiceRemarks?: string;

  @Prop({ trim: true, maxlength: 2000 })
  invoiceNotes2?: string;

  @Prop({ trim: true, maxlength: 60 })
  stampTitle?: string;

  @Prop({ trim: true, maxlength: 80 })
  stampName?: string;

  /** The scanned signature (small JPEG/PNG). Left out of normal reads; the invoice PDF and the stamp endpoint ask for it. */
  @Prop({ type: Buffer, select: false })
  stampImage?: Buffer;

  @Prop({ trim: true })
  stampImageType?: string;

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

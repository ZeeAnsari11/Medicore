import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { BRANCH_SCOPED } from '../../../common/tenancy/branch-scope.plugin';
import { HydratedDocument, Types } from 'mongoose';
import { v7 as uuidv7 } from 'uuid';
import { SaleItem, SaleItemSchema } from './sale.schema';

export type DeliveryChallanDocument = HydratedDocument<DeliveryChallan>;

/**
 * Goods handed to a customer before a sale is placed. Stock leaves when the challan is made (the lines hold their batch
 * allocations, like a sale's). It has no amount, payment or journal entry, and it lives in its own collection so it can
 * never reach the sales reports. A later sale for the customer picks the lines up without taking the stock again.
 */
@Schema({ timestamps: true, collection: 'delivery_challans', ...BRANCH_SCOPED })
export class DeliveryChallan {
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  @Prop({ required: true, type: Types.ObjectId, ref: 'Tenant', index: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true, type: Types.ObjectId, ref: 'Branch', index: true })
  branchId: Types.ObjectId;

  @Prop({ required: true, type: String, ref: 'Customer' })
  customerId: string;

  /** DC-{branch code}-000001 */
  @Prop({ required: true, trim: true })
  challanNumber: string;

  @Prop({ required: true, enum: ['OPEN', 'INVOICED', 'CANCELLED'], default: 'OPEN' })
  status: 'OPEN' | 'INVOICED' | 'CANCELLED';

  @Prop({ type: [SaleItemSchema], required: true })
  items: SaleItem[];

  @Prop({ required: true, min: 0, default: 0 })
  total: number;

  @Prop({ trim: true })
  notes?: string;

  @Prop({ required: true, type: Types.ObjectId, ref: 'User' })
  createdBy: Types.ObjectId;

  @Prop({ required: true, type: Types.ObjectId, ref: 'User', index: true })
  orderBookerId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  orderBookerName: string;

  /** The sale this challan was merged into. */
  @Prop({ type: String })
  saleId?: string;

  @Prop({ required: true, default: Date.now })
  challanDate: Date;

  @Prop({ type: Date, default: null })
  deletedAt: Date | null;
}

export const DeliveryChallanSchema = SchemaFactory.createForClass(DeliveryChallan);
DeliveryChallanSchema.index({ tenantId: 1, branchId: 1, challanNumber: 1 }, { unique: true });
DeliveryChallanSchema.index({ tenantId: 1, customerId: 1, status: 1 });
DeliveryChallanSchema.index({ tenantId: 1, branchId: 1, status: 1, challanDate: -1 });

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { BRANCH_SCOPED } from '../../../common/tenancy/branch-scope.plugin';
import { v7 as uuidv7 } from 'uuid';

export type LenderDocument = HydratedDocument<Lender>;

/**
 * A person or bank money is borrowed from, in one branch: the same name in two branches is two lenders. Loans point at it by
 * name (`nameKey` is the lower-cased, single-spaced name) and branch.
 */
@Schema({ timestamps: true, collection: 'loan_lenders', ...BRANCH_SCOPED })
export class Lender {
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  @Prop({ required: true, type: Types.ObjectId, ref: 'Tenant', index: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true, type: Types.ObjectId, ref: 'Branch', index: true })
  branchId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true })
  nameKey: string;
}

export const LenderSchema = SchemaFactory.createForClass(Lender);
LenderSchema.index({ tenantId: 1, branchId: 1, nameKey: 1 }, { unique: true });

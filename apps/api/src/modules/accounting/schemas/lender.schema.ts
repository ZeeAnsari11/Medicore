import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { v7 as uuidv7 } from 'uuid';

export type LenderDocument = HydratedDocument<Lender>;

/** A person or bank money is borrowed from. Loans point at it by name (`nameKey` is the lower-cased, single-spaced name). */
@Schema({ timestamps: true, collection: 'lenders' })
export class Lender {
  @Prop({ type: String, default: () => uuidv7() })
  _id: string;

  @Prop({ required: true, type: Types.ObjectId, ref: 'Tenant', index: true })
  tenantId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true })
  nameKey: string;
}

export const LenderSchema = SchemaFactory.createForClass(Lender);
LenderSchema.index({ tenantId: 1, nameKey: 1 }, { unique: true });

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { TenantStatus } from '@medicore/shared-types';

export type TenantDocument = HydratedDocument<Tenant>;

@Schema({ timestamps: true, collection: 'tenants' })
export class Tenant {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({
    required: true,
    trim: true,
    lowercase: true,
    unique: true,
    index: true,
  })
  slug: string;

  @Prop({ required: true, enum: TenantStatus, default: TenantStatus.TRIAL })
  status: TenantStatus;

  /** Set while SUSPENDED: the status to restore on reactivation, so a trial stays a trial. */
  @Prop({ enum: TenantStatus })
  statusBeforeSuspension?: TenantStatus;

  /** The company logo (small JPEG/PNG), one for the whole tenant: printed top-left on every PDF and shown in the apps instead of the Medicore logo. */
  @Prop({ type: Buffer })
  logoImage?: Buffer;

  @Prop({ trim: true })
  logoImageType?: string;
}

export const TenantSchema = SchemaFactory.createForClass(Tenant);

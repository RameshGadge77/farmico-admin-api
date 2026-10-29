import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type BusinessVerificationDocument = HydratedDocument<BusinessVerification>;

export enum BusinessVerificationType {
  PAN = 'pan',
  GSTIN = 'gstin',
  CIN = 'cin',
  FSSAI = 'fssai',
  IEC = 'iec',
  BANK = 'bank',
  UDYAM = 'udyam',
}

/**
 * An immutable-ish audit record for each third-party KYB check.  The raw
 * provider payload is retained for an authorised administrator; the mobile
 * client only receives the redacted status returned by the controller.
 */
@Schema({ timestamps: true })
export class BusinessVerification {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  user: Types.ObjectId;

  @Prop({ type: String, enum: BusinessVerificationType, required: true, index: true })
  type: BusinessVerificationType;

  @Prop({ required: true })
  idNumber: string;

  @Prop()
  clientId?: string;

  @Prop({ enum: ['verified', 'pending_review', 'approved', 'rejected'], default: 'pending_review' })
  status: string;

  @Prop({ type: Object, default: {} })
  providerData: Record<string, unknown>;

  @Prop()
  providerMessage?: string;

  @Prop({ type: Types.ObjectId, ref: 'Admin' })
  reviewedBy?: Types.ObjectId;

  @Prop()
  reviewedAt?: Date;

  @Prop()
  rejectionReason?: string;
}

export const BusinessVerificationSchema = SchemaFactory.createForClass(BusinessVerification);
BusinessVerificationSchema.index({ user: 1, type: 1 }, { unique: true });

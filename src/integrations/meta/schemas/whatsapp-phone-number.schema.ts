import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { WhatsAppEntityStatus } from '../constants/meta.constants';

export type WhatsAppPhoneNumberDocument = WhatsAppPhoneNumber & Document;

@Schema({ timestamps: true, collection: 'whatsapp_phone_numbers' })
export class WhatsAppPhoneNumber {
  @Prop({ type: Types.ObjectId, ref: 'WhatsAppBusinessAccount', required: true })
  wabaRef: Types.ObjectId;

  @Prop({ type: String, required: true })
  wabaId: string;

  @Prop({ type: String, required: true, unique: true })
  phoneNumberId: string;

  @Prop({ type: String, required: true })
  displayPhoneNumber: string;

  @Prop({ type: String })
  verifiedName?: string;

  @Prop({ type: String })
  qualityRating?: string;

  @Prop({ type: String })
  codeVerificationStatus?: string;

  @Prop({ type: String })
  platformType?: string;

  @Prop({
    type: String,
    enum: Object.values(WhatsAppEntityStatus),
    default: WhatsAppEntityStatus.ACTIVE,
  })
  status: WhatsAppEntityStatus;

  @Prop({ type: Boolean, default: false })
  isDefault: boolean;
}

export const WhatsAppPhoneNumberSchema =
  SchemaFactory.createForClass(WhatsAppPhoneNumber);

WhatsAppPhoneNumberSchema.index({ wabaId: 1 });
WhatsAppPhoneNumberSchema.index({ displayPhoneNumber: 1 });

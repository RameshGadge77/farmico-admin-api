import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { WhatsAppEntityStatus } from '../constants/meta.constants';

export type WhatsAppBusinessAccountDocument = WhatsAppBusinessAccount & Document;

@Schema({ timestamps: true, collection: 'whatsapp_business_accounts' })
export class WhatsAppBusinessAccount {
  @Prop({ type: Types.ObjectId, ref: 'MetaConnection', required: true })
  connectionId: Types.ObjectId;

  @Prop({ type: String, required: true, unique: true })
  wabaId: string;

  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String })
  currency?: string;

  @Prop({ type: String })
  timezone?: string;

  @Prop({ type: String })
  messageTemplateNamespace?: string;

  @Prop({
    type: String,
    enum: Object.values(WhatsAppEntityStatus),
    default: WhatsAppEntityStatus.ACTIVE,
  })
  status: WhatsAppEntityStatus;
}

export const WhatsAppBusinessAccountSchema = SchemaFactory.createForClass(
  WhatsAppBusinessAccount,
);

WhatsAppBusinessAccountSchema.index({ connectionId: 1 });

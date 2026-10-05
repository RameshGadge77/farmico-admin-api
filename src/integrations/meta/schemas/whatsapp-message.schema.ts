import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import {
  WhatsAppMessageDirection,
  WhatsAppMessageStatus,
  WhatsAppMessageType,
} from '../constants/meta.constants';

export type WhatsAppMessageDocument = WhatsAppMessage & Document;

@Schema({ timestamps: true, collection: 'whatsapp_messages' })
export class WhatsAppMessage {
  @Prop({ type: Types.ObjectId, ref: 'WhatsAppConversation', required: true })
  conversationId: Types.ObjectId;

  /** Meta WhatsApp message ID (wamid). Unique for idempotent webhook handling. */
  @Prop({ type: String, required: true, unique: true })
  wamid: string;

  @Prop({
    type: String,
    enum: Object.values(WhatsAppMessageDirection),
    required: true,
  })
  direction: WhatsAppMessageDirection;

  @Prop({
    type: String,
    enum: Object.values(WhatsAppMessageType),
    default: WhatsAppMessageType.TEXT,
  })
  messageType: WhatsAppMessageType;

  @Prop({ type: String })
  text?: string;

  @Prop({
    type: {
      id: String,
      mimeType: String,
      sha256: String,
      caption: String,
    },
    _id: false,
  })
  media?: {
    id?: string;
    mimeType?: string;
    sha256?: string;
    caption?: string;
  };

  @Prop({
    type: String,
    enum: Object.values(WhatsAppMessageStatus),
    default: WhatsAppMessageStatus.QUEUED,
  })
  status: WhatsAppMessageStatus;

  @Prop({ type: Date, required: true })
  timestamp: Date;

  @Prop({ type: String })
  phoneNumberId?: string;

  @Prop({ type: String })
  customerPhoneNumber?: string;

  @Prop({ type: String })
  errorCode?: string;

  @Prop({ type: String })
  errorMessage?: string;

  /** Sanitized subset of Meta payload for debugging (no tokens). */
  @Prop({ type: Object })
  rawMetaPayload?: Record<string, unknown>;
}

export const WhatsAppMessageSchema =
  SchemaFactory.createForClass(WhatsAppMessage);

WhatsAppMessageSchema.index({ conversationId: 1, createdAt: -1 });
WhatsAppMessageSchema.index({ status: 1 });

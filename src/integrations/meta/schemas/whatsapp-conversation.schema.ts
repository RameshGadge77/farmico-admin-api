import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { WhatsAppConversationStatus } from '../constants/meta.constants';

export type WhatsAppConversationDocument = WhatsAppConversation & Document;

@Schema({ timestamps: true, collection: 'whatsapp_conversations' })
export class WhatsAppConversation {
  @Prop({ type: Types.ObjectId, refPath: 'customerModel' })
  customerRef?: Types.ObjectId;

  @Prop({ type: String, enum: ['User', 'Admin'] })
  customerModel?: 'User' | 'Admin';

  @Prop({ type: String, required: true, index: true })
  phoneNumberId: string;

  @Prop({ type: String, required: true, index: true })
  customerPhoneNumber: string;

  @Prop({ type: String })
  customerName?: string;

  @Prop({
    type: String,
    enum: Object.values(WhatsAppConversationStatus),
    default: WhatsAppConversationStatus.OPEN,
  })
  status: WhatsAppConversationStatus;

  @Prop({ type: Date })
  lastMessageAt?: Date;

  @Prop({ type: String })
  lastMessagePreview?: string;

  /** Unread inbound messages awaiting agent attention. */
  @Prop({ type: Number, default: 0, min: 0 })
  unreadCount?: number;
}

export const WhatsAppConversationSchema = SchemaFactory.createForClass(
  WhatsAppConversation,
);

WhatsAppConversationSchema.index(
  { phoneNumberId: 1, customerPhoneNumber: 1 },
  { unique: true },
);

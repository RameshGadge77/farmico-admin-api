import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class SupportTicket extends Document {
  @Prop({ type: String, required: true })
  query: string;

  @Prop({ type: [String], default: [] })
  imageUrls: string[];

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  user: Types.ObjectId;

  @Prop({
    type: String,
    enum: ['open', 'pending', 'closed', 'in_progress', 'resolved'],
    default: 'open',
  })
  status: string;

  @Prop({ type: String, unique: true, sparse: true })
  ticketNumber?: string;
}

export const SupportTicketSchema =
  SchemaFactory.createForClass(SupportTicket);

SupportTicketSchema.index({ user: 1 });
SupportTicketSchema.index({ status: 1 });
SupportTicketSchema.index({ createdAt: -1 });

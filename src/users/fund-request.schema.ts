import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type FundRequestDocument = FundRequest & Document;

@Schema({ timestamps: true })
export class FundRequest {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  requestedAmount: number;

  @Prop({ required: false })
  allottedAmount?: number;

  @Prop({ maxlength: 500 })
  description: string;

  @Prop({ maxlength: 200 })
  purpose: string;

  @Prop({
    enum: ['PENDING', 'APPROVED', 'REJECTED'],
    default: 'PENDING',
  })
  status: 'PENDING' | 'APPROVED' | 'REJECTED';

  @Prop({ type: Types.ObjectId, ref: 'Admin' })
  processedBy: Types.ObjectId;

  @Prop()
  processedAt: Date;

  @Prop({ maxlength: 500 })
  adminComments: string;

  @Prop({ default: Date.now })
  createdAt: Date;

  @Prop({ default: Date.now })
  updatedAt: Date;
}

export const FundRequestSchema = SchemaFactory.createForClass(FundRequest);

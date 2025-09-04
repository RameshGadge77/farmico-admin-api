import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type FundDocument = Fund & Document;

@Schema({ timestamps: true })
export class Fund {
  @Prop({ type: Types.ObjectId, refPath: 'ownerModel', required: true })
  ownerId: Types.ObjectId;

  @Prop({
    type: String,
    required: true,
    enum: ['User', 'Admin'],
    default: 'User',
  })
  ownerModel: 'User' | 'Admin';

  @Prop({ type: String, required: true })
  ownerEmail: string;

  @Prop({ type: String, required: true })
  ownerName: string;

  @Prop({ type: Number, default: 0, min: 0 })
  approvedFunds: number;

  @Prop({ type: Number, default: 0, min: 0 })
  availableFunds: number;

  @Prop({ type: Number, default: 0, min: 0 })
  reservedFunds: number;

  @Prop({ type: Number, default: 0, min: 0 })
  totalSpent: number;

  @Prop({ type: Date, default: Date.now })
  lastFundUpdate: Date;

  @Prop({ type: Types.ObjectId, refPath: 'lastUpdatedByModel' })
  lastUpdatedBy: Types.ObjectId;

  @Prop({
    type: String,
    enum: ['User', 'Admin'],
    default: 'Admin',
  })
  lastUpdatedByModel: 'User' | 'Admin';

  @Prop({ type: String })
  lastUpdateReason: string;

  @Prop({ type: Boolean, default: true })
  isActive: boolean;

  @Prop({ type: Date, default: Date.now })
  createdAt: Date;

  @Prop({ type: Date, default: Date.now })
  updatedAt: Date;
}

export const FundSchema = SchemaFactory.createForClass(Fund);

// Indexes for better performance
FundSchema.index({ ownerId: 1, ownerModel: 1 });
FundSchema.index({ ownerEmail: 1 });
FundSchema.index({ isActive: 1 });
FundSchema.index({ createdAt: 1 });

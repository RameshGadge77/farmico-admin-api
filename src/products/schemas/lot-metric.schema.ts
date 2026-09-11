import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema, Types } from 'mongoose';

export enum LotMetricVerificationStatus {
  SELLER_DECLARED = 'SELLER_DECLARED',
  FARMICO_VERIFIED = 'FARMICO_VERIFIED',
  AI_QUALITY_VERIFIED = 'AI_QUALITY_VERIFIED',
}

@Schema({ _id: false })
export class LotMetricHistoryEntry {
  @Prop({ type: MongooseSchema.Types.Mixed, required: true })
  value: string | number;

  @Prop({
    type: String,
    enum: Object.values(LotMetricVerificationStatus),
    required: true,
  })
  status: LotMetricVerificationStatus;

  @Prop({ type: Date, required: true, default: Date.now })
  recordedAt: Date;

  @Prop({ type: Types.ObjectId, required: false })
  recordedBy?: Types.ObjectId;

  @Prop({ type: String, required: false, trim: true })
  note?: string;
}

export const LotMetricHistoryEntrySchema =
  SchemaFactory.createForClass(LotMetricHistoryEntry);

@Schema({ _id: false })
export class LotMetric {
  /** Original seller-entered value. Never overwritten by verification. */
  @Prop({ type: MongooseSchema.Types.Mixed, required: false })
  declared?: string | number;

  /** FARMICO / AI verified value. Independent of declared. */
  @Prop({ type: MongooseSchema.Types.Mixed, required: false })
  verified?: string | number;

  @Prop({
    type: String,
    enum: Object.values(LotMetricVerificationStatus),
    default: LotMetricVerificationStatus.SELLER_DECLARED,
  })
  status: LotMetricVerificationStatus;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
  verifiedBy?: Types.ObjectId;

  @Prop({ type: Date, required: false })
  verifiedAt?: Date;

  @Prop({ type: [LotMetricHistoryEntrySchema], default: [] })
  history?: LotMetricHistoryEntry[];
}

export const LotMetricSchema = SchemaFactory.createForClass(LotMetric);

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export enum DealActivityAction {
  CREATED = 'CREATED',
  APPROVED = 'APPROVED',
  PRICE_CHANGED = 'PRICE_CHANGED',
  QUANTITY_CHANGED = 'QUANTITY_CHANGED',
  PAUSED = 'PAUSED',
  RESUMED = 'RESUMED',
  WITHDRAWN = 'WITHDRAWN',
  CANCELLED = 'CANCELLED',
  DELETED = 'DELETED',
  ARCHIVED = 'ARCHIVED',
}

@Schema({ timestamps: true, collection: 'deal_activity_events' })
export class DealActivityEvent extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Order', required: false, index: true })
  orderId?: Types.ObjectId;

  @Prop({
    type: Types.ObjectId,
    ref: 'ProductListing',
    required: false,
    index: true,
  })
  productListingId?: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(DealActivityAction),
    required: true,
    index: true,
  })
  action: DealActivityAction;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  actorUserId: Types.ObjectId;

  @Prop({ type: String, required: false })
  actorUserModel?: string;

  @Prop({ type: String, required: false })
  oldValue?: string;

  @Prop({ type: String, required: false })
  newValue?: string;

  @Prop({ type: String, required: false })
  resultingMarketStatus?: string;

  @Prop({ type: String, required: false })
  deviceOrSessionRef?: string;

  @Prop({ type: String, required: false })
  note?: string;

  @Prop({ type: Object, required: false })
  meta?: Record<string, unknown>;
}

export const DealActivityEventSchema =
  SchemaFactory.createForClass(DealActivityEvent);

DealActivityEventSchema.index({ orderId: 1, createdAt: -1 });
DealActivityEventSchema.index({ productListingId: 1, createdAt: -1 });

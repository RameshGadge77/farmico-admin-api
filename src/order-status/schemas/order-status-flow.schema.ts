import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export enum OrderStatusEnum {
  TRADE_EXECUTED = 'trade_executed',
  UNDER_REVIEW = 'under_review',
  DISPATCHED = 'dispatched',
  DELIVERED = 'delivered',
  REJECTED = 'rejected',
}

@Schema({ timestamps: true })
export class OrderStatusFlow extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Trade', required: true })
  tradeId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order', required: true })
  buyOrderId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order', required: true })
  sellOrderId: Types.ObjectId;

  @Prop({ type: String, required: true })
  symbol: string;

  @Prop({ type: Number, required: true })
  quantity: number;

  @Prop({ type: Number, required: true })
  price: number;

  @Prop({ type: Types.ObjectId, refPath: 'buyerModel', required: true })
  buyer: Types.ObjectId;

  @Prop({ type: String, required: true, enum: ['User', 'Admin'] })
  buyerModel: string;

  @Prop({ type: Types.ObjectId, refPath: 'sellerModel', required: true })
  seller: Types.ObjectId;

  @Prop({ type: String, required: true, enum: ['User', 'Admin'] })
  sellerModel: string;

  @Prop({
    type: String,
    enum: Object.values(OrderStatusEnum),
    default: OrderStatusEnum.TRADE_EXECUTED,
  })
  status: OrderStatusEnum;

  @Prop({ type: Date, default: Date.now })
  tradeExecutedAt: Date;

  @Prop({ type: Date })
  underReviewAt?: Date;

  @Prop({ type: Date })
  dispatchedAt?: Date;

  @Prop({ type: Date })
  deliveredAt?: Date;

  @Prop({ type: Types.ObjectId, ref: 'Admin' })
  reviewedBy?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Admin' })
  dispatchApprovedBy?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Admin' })
  deliveryConfirmedBy?: Types.ObjectId;

  @Prop({ type: String })
  reviewNotes?: string;

  @Prop({ type: String })
  dispatchNotes?: string;

  @Prop({ type: String })
  deliveryNotes?: string;

  @Prop({ type: Date })
  rejectedAt?: Date;

  @Prop({ type: Types.ObjectId, ref: 'Admin' })
  rejectedBy?: Types.ObjectId;

  @Prop({ type: String })
  rejectionReason?: string;

  // Reference to dispatch record when created
  @Prop({ type: Types.ObjectId, ref: 'Dispatch' })
  dispatchId?: Types.ObjectId;

  // Storage unit and listing references for tracking inventory source
  @Prop({ type: String })
  storageUnitId?: string;

  @Prop({ type: String })
  listingId?: string;
}

export const OrderStatusFlowSchema =
  SchemaFactory.createForClass(OrderStatusFlow);

// Index for efficient querying
OrderStatusFlowSchema.index({ status: 1 });
OrderStatusFlowSchema.index({ buyer: 1 });
OrderStatusFlowSchema.index({ seller: 1 });

// Compound unique index to allow multiple order status flows for same trade but different storage units
OrderStatusFlowSchema.index(
  { tradeId: 1, storageUnitId: 1 },
  { unique: true, sparse: true }
);

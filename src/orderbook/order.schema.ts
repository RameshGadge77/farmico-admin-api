import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { OrderBrokerAssignedStatus } from './order-broker-assignment.enum';

@Schema({ _id: false })
export class OrderBrokerAssignmentHistory {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  brokerId: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(OrderBrokerAssignedStatus),
    required: true,
  })
  status: OrderBrokerAssignedStatus;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  assignedBy?: Types.ObjectId;

  @Prop({ type: Date, default: Date.now })
  assignedAt: Date;

  @Prop({ type: Date })
  respondedAt?: Date;

  @Prop({ type: String })
  notes?: string;
}

@Schema({ timestamps: true })
export class Order extends Document {
  @Prop({ type: Types.ObjectId, refPath: 'userModel', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true, enum: ['User', 'Admin'] })
  userModel: string;

  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  // For sell orders, this references the specific product listing being sold
  @Prop({ type: Types.ObjectId, ref: 'ProductListing', required: false })
  productListingId?: Types.ObjectId;

  // Link to the ActiveSku entry that represents this active listing/SKU for the seller
  @Prop({ type: Types.ObjectId, ref: 'ActiveSku', required: false })
  activeSkuId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order', required: false })
  parentOrderId?: Types.ObjectId;

  @Prop({
    type: String,
    enum: ['PRIMARY', 'FILLED_SNAPSHOT'],
    default: 'PRIMARY',
  })
  entryType: 'PRIMARY' | 'FILLED_SNAPSHOT';

  // Trading symbol for this order (currently the listing skuId)
  @Prop({ type: String, required: false })
  symbol?: string;

  // Explicit SKU identifier for this order (same as symbol for listing-based trades)
  @Prop({ type: String, required: false })
  skuId?: string;

  @Prop({ type: Types.ObjectId, ref: 'UserAddress', required: false })
  deliveryAddressId?: Types.ObjectId;

  @Prop({ nullable: true })
  grn: string;

  @Prop({ type: Boolean, required: true, default: false })
  retained: boolean;

  @Prop({ type: Boolean, required: true, default: false })
  dispatched: boolean;

  @Prop({ enum: ['BUY', 'SELL'], required: true })
  side: 'BUY' | 'SELL';

  @Prop({ enum: ['MARKET', 'LIMIT'], required: true })
  orderType: 'MARKET' | 'LIMIT';

  @Prop({ required: false }) // Market orders may not have a price initially
  price: number;

  @Prop({ required: false })
  originalPrice?: number;

  @Prop({ type: Number, default: 0 })
  reservedAmount: number;

  @Prop({ type: Number, default: 0 })
  executedAmount: number;

  @Prop({ type: Number, default: 0 })
  executedQuantity: number;

  @Prop({ required: false })
  averageExecutedPrice?: number;

  @Prop({ required: true })
  quantity: number;

  @Prop({
    enum: [
      'OPEN',
      'PARTIALLY_FILLED',
      'FILLED',
      'CANCELLED',
      'PAUSED',
      'WITHDRAWN',
    ],
    default: 'OPEN',
  })
  status: string;

  /** Status before pause, used to restore correctly on resume. */
  @Prop({ type: String, required: false })
  statusBeforePause?: string;

  @Prop({ type: Date, required: false })
  pausedAt?: Date;

  @Prop({ type: Date, required: false })
  withdrawnAt?: Date;

  // Track filled quantity for partial fills
  @Prop({ type: Number, default: 0 })
  filledQuantity: number;

  // Remaining quantity (quantity - filledQuantity)
  @Prop({ type: Number })
  remainingQuantity: number;

  // Removed timeInForce for now - will be added later
  // @Prop({ enum: ['GTC', 'IOC', 'FOK'], default: 'GTC' })
  // timeInForce: string;

  /** Optional broker representing the order owner (buyer or seller). */
  @Prop({
    type: String,
    enum: OrderBrokerAssignedStatus,
    default: OrderBrokerAssignedStatus.NONE,
  })
  brokerAssigned: OrderBrokerAssignedStatus;

  @Prop({ type: Types.ObjectId, ref: 'User', required: false })
  brokerId?: Types.ObjectId;

  @Prop({ type: Date, required: false })
  brokerAssignedAt?: Date;

  @Prop({ type: Date, required: false })
  brokerRespondedAt?: Date;

  @Prop({ type: String, required: false })
  brokerResponseNotes?: string;

  @Prop({ type: [OrderBrokerAssignmentHistory], default: [] })
  brokerAssignmentHistory: OrderBrokerAssignmentHistory[];
}

export const OrderSchema = SchemaFactory.createForClass(Order);

// Helpful indexes
OrderSchema.index({ symbol: 1 });
OrderSchema.index({ skuId: 1 });
OrderSchema.index({ activeSkuId: 1 });
OrderSchema.index({ parentOrderId: 1, entryType: 1 });
OrderSchema.index({ brokerId: 1 });
OrderSchema.index({ brokerAssigned: 1, brokerId: 1 });
OrderSchema.index({ userId: 1, brokerAssigned: 1 });
OrderSchema.index({ 'brokerAssignmentHistory.brokerId': 1 });

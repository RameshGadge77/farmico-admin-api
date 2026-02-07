import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type TransactionDocument = Transaction & Document;

@Schema({ timestamps: true })
export class Transaction extends Document {
  // User reference - can be buyer or seller
  @Prop({ type: Types.ObjectId, refPath: 'userModel', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true, enum: ['User', 'Admin'] })
  userModel: string;

  // Transaction type
  @Prop({
    type: String,
    required: true,
    enum: ['COMMODITY_LISTING', 'ORDER_PLACED', 'ORDER_FILLED', 'FUND_APPROVED'],
  })
  transactionType: 'COMMODITY_LISTING' | 'ORDER_PLACED' | 'ORDER_FILLED' | 'FUND_APPROVED';

  // User role in this transaction
  @Prop({ type: String, required: true, enum: ['SELLER', 'BUYER'] })
  userRole: 'SELLER' | 'BUYER';

  // Transaction amount (price * quantity for orders/listings, approved amount for funds)
  @Prop({ type: Number, required: true, min: 0 })
  amount: number;

  // Optional: Product/Commodity details for listings and orders
  @Prop({ type: Types.ObjectId, ref: 'Product', required: false })
  productId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductListing', required: false })
  productListingId?: Types.ObjectId;

  // Order details for order-related transactions
  @Prop({ type: Types.ObjectId, ref: 'Order', required: false })
  orderId?: Types.ObjectId;

  // Trade reference when order is FILLED / PARTIALLY_FILLED
  @Prop({ type: Types.ObjectId, ref: 'Trade', required: false })
  tradeId?: Types.ObjectId;

  @Prop({ type: String, required: false, enum: ['BUY', 'SELL'] })
  orderSide?: 'BUY' | 'SELL';

  @Prop({ type: String, required: false, enum: ['MARKET', 'LIMIT'] })
  orderType?: 'MARKET' | 'LIMIT';

  @Prop({ type: Number, required: false, min: 0 })
  orderPrice?: number;

  @Prop({ type: Number, required: false, min: 0 })
  orderQuantity?: number;

  // Fund request details for fund-related transactions
  @Prop({ type: Types.ObjectId, ref: 'FundRequest', required: false })
  fundRequestId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
  approvedBy?: Types.ObjectId;

  // Transaction status
  @Prop({
    type: String,
    required: true,
    enum: ['PENDING', 'COMPLETED', 'CANCELLED', 'FAILED'],
    default: 'COMPLETED',
  })
  status: 'PENDING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';

  // Additional metadata
  @Prop({ type: String, required: false, maxlength: 500 })
  description?: string;

  @Prop({ type: Object, required: false })
  metadata?: Record<string, any>;
}

export const TransactionSchema = SchemaFactory.createForClass(Transaction);

// Indexes for efficient querying
TransactionSchema.index({ userId: 1, createdAt: -1 });
TransactionSchema.index({ transactionType: 1, createdAt: -1 });
TransactionSchema.index({ userRole: 1, createdAt: -1 });
TransactionSchema.index({ status: 1 });
TransactionSchema.index({ productId: 1 });
TransactionSchema.index({ orderId: 1 });
TransactionSchema.index({ tradeId: 1 });
TransactionSchema.index({ fundRequestId: 1 });

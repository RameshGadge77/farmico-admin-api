import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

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

  @Prop({ required: true })
  symbol: string;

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

  @Prop({ required: true })
  quantity: number;

  @Prop({
    enum: ['OPEN', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED'],
    default: 'OPEN',
  })
  status: string;

  // Track filled quantity for partial fills
  @Prop({ type: Number, default: 0 })
  filledQuantity: number;

  // Remaining quantity (quantity - filledQuantity)
  @Prop({ type: Number })
  remainingQuantity: number;

  // Removed timeInForce for now - will be added later
  // @Prop({ enum: ['GTC', 'IOC', 'FOK'], default: 'GTC' })
  // timeInForce: string;
}

export const OrderSchema = SchemaFactory.createForClass(Order);

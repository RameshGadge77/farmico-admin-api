import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Order extends Document {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Market', required: true })
  productId: Types.ObjectId;

  @Prop({ required: true })
  symbol: string;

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

  // Removed timeInForce for now - will be added later
  // @Prop({ enum: ['GTC', 'IOC', 'FOK'], default: 'GTC' })
  // timeInForce: string;
}

export const OrderSchema = SchemaFactory.createForClass(Order);

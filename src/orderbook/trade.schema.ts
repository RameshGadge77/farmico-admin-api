import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Trade extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Order', required: true })
  buyOrderId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order', required: true })
  sellOrderId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  // For sell-side, which listing/SKU this trade consumed inventory from
  @Prop({ type: Types.ObjectId, ref: 'ProductListing', required: false })
  productListingId?: Types.ObjectId;

  @Prop({ required: true })
  symbol: string;

  // Explicit SKU identifier (mirrors symbol for listing-based trades)
  @Prop({ type: String, required: false })
  skuId?: string;

  @Prop({ required: true })
  price: number;

  @Prop({ required: true })
  quantity: number;
}

export const TradeSchema = SchemaFactory.createForClass(Trade);

// Add compound index to prevent duplicate trades
TradeSchema.index(
  {
    buyOrderId: 1,
    sellOrderId: 1,
    price: 1,
    quantity: 1,
    createdAt: 1,
  },
  { unique: true },
);

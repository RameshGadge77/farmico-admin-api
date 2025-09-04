import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class SellerInventory extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  sellerId: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  availableQuantity: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  reservedQuantity: number; // Units in pending sell orders

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  totalQuantity: number; // Total units across all listings
}

export const SellerInventorySchema = SchemaFactory.createForClass(SellerInventory);

// Create compound index for efficient queries
SellerInventorySchema.index({ sellerId: 1, productId: 1 }, { unique: true });
SellerInventorySchema.index({ sellerId: 1 });
SellerInventorySchema.index({ productId: 1 });

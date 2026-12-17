import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true, collection: 'active_skus' })
export class ActiveSku extends Document {
  @Prop({ type: String, required: true })
  skuId: string;

  // Reference to the SKU document (_id from SKU collection).
  // Optional: external cold-storage SKUs (EXT-...) have no SKU document.
  @Prop({ type: Types.ObjectId, ref: 'SKU', required: false })
  sku?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  @Prop({
    type: String,
    enum: ['active', 'inactive'],
    default: 'active',
  })
  status: string;

  @Prop({ type: Date, default: Date.now })
  activatedAt: Date;

  @Prop({ type: Date, required: false })
  deactivatedAt?: Date;
}

export const ActiveSkuSchema = SchemaFactory.createForClass(ActiveSku);

// Helpful indexes
ActiveSkuSchema.index({ skuId: 1 }, { unique: true });
ActiveSkuSchema.index({ sku: 1 });
ActiveSkuSchema.index({ productId: 1 });
ActiveSkuSchema.index({ status: 1 });

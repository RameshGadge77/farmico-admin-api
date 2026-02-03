import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true, collection: 'active_skus' })
export class ActiveSku extends Document {
  @Prop({ type: String, required: true })
  skuId: string;

  // Reference to the SKU document (_id from SKU collection)
  @Prop({ type: Types.ObjectId, ref: 'SKU', required: true })
  sku: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductListing', required: true })
  listingId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  seller: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'StorageUnit', required: true })
  storageUnit: Types.ObjectId;

  // Quantity that became active with this Stage 2 approval
  @Prop({ type: Number, required: true, min: 0 })
  quantity: number;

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
ActiveSkuSchema.index({ skuId: 1, listingId: 1 }, { unique: true });
ActiveSkuSchema.index({ sku: 1 });
ActiveSkuSchema.index({ seller: 1, productId: 1 });
ActiveSkuSchema.index({ status: 1 });


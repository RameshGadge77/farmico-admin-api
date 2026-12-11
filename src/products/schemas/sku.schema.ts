import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class SKU extends Document {
  @Prop({ type: String, required: true, unique: true })
  skuId: string; // Generated SKU identifier

  @Prop({ type: String, required: true })
  receiptId: string; // Receipt identifier (doesn't need to exist in receipts table)

  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId; // Reference to product

  @Prop({ type: String, required: false })
  brandName?: string; // Optional brand name

  @Prop({ type: String, required: false })
  partyName?: string; // Optional party / counterparty name

  @Prop({ type: Date, required: false })
  bestBefore?: Date; // Expiry date carried forward to product listings

  @Prop({ type: Types.ObjectId, ref: 'StorageUnit', required: true })
  storageUnit: Types.ObjectId; // Storage location for this SKU

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: true })
  createdBy: Types.ObjectId; // Admin who created this SKU

  @Prop({ type: String, default: 'active', enum: ['active', 'inactive'] })
  status: string;
}

export const SKUSchema = SchemaFactory.createForClass(SKU);

// Indexes
SKUSchema.index({ skuId: 1 }, { unique: true });
SKUSchema.index({ receiptId: 1 });
SKUSchema.index({ productId: 1 });
SKUSchema.index({ status: 1 });

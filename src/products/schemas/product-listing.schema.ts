import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class ProductListing extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  // SKU ID - unique identifier for this listing (generated from receipt)
  @Prop({ type: String, required: true })
  skuId: string;

  // Reference to the receipt this SKU/listing came from
  @Prop({ type: Types.ObjectId, ref: 'Receipt', required: true })
  receiptId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'StorageUnit', required: true })
  storageUnit: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  availableUnits: number;

  // Track quantity from receipt (total quantity when listing was created)
  @Prop({ type: Number, required: true, min: 0 })
  originalQuantity: number;

  // Track how much has been listed/sold
  @Prop({ type: Number, required: true, min: 0, default: 0 })
  listedQuantity: number;

  @Prop({ type: String, required: false })
  description?: string;

  @Prop({ type: [String], required: false, default: [] })
  images?: string[];

  @Prop({ type: [String], required: false, default: [] })
  videos?: string[];

  @Prop({ type: Types.ObjectId, required: true })
  seller: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  createdBy: Types.ObjectId;

  @Prop({
    type: String,
    enum: ['active', 'inactive', 'fully_listed'],
    default: 'active',
  })
  status: string;

  @Prop({ type: Boolean, default: false })
  stockApproved: boolean;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
  stockApprovedBy: Types.ObjectId;

  @Prop({ type: Boolean, required: false, default: false })
  qualityCheck?: boolean;

  @Prop({ type: Date, required: false })
  bestBefore?: Date;

  @Prop({ type: [String], default: [], required: false })
  documents?: string[];

  // Flag to track if all quantity is listed on marketplace
  @Prop({ type: Boolean, default: false })
  fullyListed: boolean;

  // Date when fully listed
  @Prop({ type: Date, required: false })
  fullyListedAt?: Date;
}

export const ProductListingSchema =
  SchemaFactory.createForClass(ProductListing);

// Indexes for better performance
ProductListingSchema.index({ skuId: 1 }); // Non-unique: multiple fragment listings share same SKU
ProductListingSchema.index({ receiptId: 1 });
ProductListingSchema.index({ skuId: 1, receiptId: 1 }); // Compound index for receipt fragments
ProductListingSchema.index({ productId: 1 });
ProductListingSchema.index({ seller: 1 });
ProductListingSchema.index({ status: 1 });
ProductListingSchema.index({ fullyListed: 1 });

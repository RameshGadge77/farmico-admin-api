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

  // Quantity not sold (initially = originalQuantity; decreases when order is filled)
  @Prop({ type: Number, required: true, min: 0, default: 0 })
  availableUnits: number;

  // Total quantity when listing was created (from receipt)
  @Prop({ type: Number, required: true, min: 0 })
  originalQuantity: number;

  // Quantity available to buy (increases when sell order is OPEN; decreases when order is filled/partially filled)
  @Prop({ type: Number, required: true, min: 0, default: 0 })
  listedQuantity: number;

  // Quantity already sold (increases when order is filled or partially filled)
  @Prop({ type: Number, required: true, min: 0, default: 0 })
  soldQuantity: number;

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

  // Two-stage listing approval workflow
  // Stage 1: Basic info approval (receiptId, skuId, quantity)
  @Prop({
    type: String,
    enum: [
      'pending_stage1',
      'approved_stage1',
      'rejected_stage1',
      'pending_stage2',
      'approved_stage2',
      'rejected_stage2',
    ],
    default: 'pending_stage1',
  })
  approvalStage: string;

  // Stage 1 approval fields
  @Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
  stage1ApprovedBy?: Types.ObjectId;

  @Prop({ type: Date, required: false })
  stage1ApprovedAt?: Date;

  @Prop({ type: String, required: false })
  stage1RejectionReason?: string;

  @Prop({ type: Date, required: false })
  stage1RejectedAt?: Date;

  // Stage 2 approval fields (media approval)
  @Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
  stage2ApprovedBy?: Types.ObjectId;

  @Prop({ type: Date, required: false })
  stage2ApprovedAt?: Date;

  @Prop({ type: String, required: false })
  stage2RejectionReason?: string;

  @Prop({ type: Date, required: false })
  stage2RejectedAt?: Date;

  // Legacy field for backward compatibility
  @Prop({
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending',
  })
  approvalStatus: string;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
  approvedBy?: Types.ObjectId;

  @Prop({ type: Date, required: false })
  approvedAt?: Date;

  @Prop({ type: String, required: false })
  rejectionReason?: string;

  @Prop({ type: Date, required: false })
  rejectedAt?: Date;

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
ProductListingSchema.index({ approvalStatus: 1 }); // Filter by approval status (legacy)
ProductListingSchema.index({ approvalStage: 1 }); // Filter by approval stage (two-stage)

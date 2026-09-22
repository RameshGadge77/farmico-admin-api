import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { LotMetric, LotMetricSchema } from './lot-metric.schema';

export enum ListingTradeAssistanceMode {
  DIRECT = 'direct',
  BROKER_ASSISTED = 'broker_assisted',
}

export enum ListingBrokerSource {
  MY_BROKER = 'my_broker',
  FARMICO_BROKER = 'farmico_broker',
}

export {
  LotMetric,
  LotMetricHistoryEntry,
  LotMetricVerificationStatus,
} from './lot-metric.schema';

@Schema({ timestamps: true })
export class ProductListing extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Product', required: false })
  productId?: Types.ObjectId;

  // SKU ID - unique identifier for this listing (generated from receipt)
  @Prop({ type: String, required: true })
  skuId: string;

  // SKU ID - unique identifier for this listing (generated from receipt)
  @Prop({ type: Types.ObjectId, ref: 'ActiveSku', required: false })
  skuDbId?: Types.ObjectId;

  // Reference to the receipt this SKU/listing came from (optional for external storage)
  @Prop({ type: Types.ObjectId, ref: 'Receipt', required: false })
  receiptId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'StorageUnit', required: false })
  storageUnit?: Types.ObjectId;

  /** Where inventory is stored for this listing. */
  @Prop({
    type: String,
    enum: ['farmico_partner', 'external'],
    default: 'farmico_partner',
  })
  storageType?: 'farmico_partner' | 'external';

  @Prop({
    type: {
      name: { type: String },
      address: { type: String },
      contact: { type: String },
      receiptImageUrl: { type: String },
      brandName: { type: String },
    },
    required: false,
  })
  externalStorage?: {
    name?: string;
    address?: string;
    contact?: string;
    receiptImageUrl?: string;
    brandName?: string;
  };

  @Prop({ type: String, required: false, trim: true })
  origin?: string;

  @Prop({ type: Number, required: false, min: 0 })
  grossWeightPerUnit?: number;

  // Lot-level seller-declared / FARMICO-verified metrics (not Product/Variant master)
  @Prop({ type: LotMetricSchema, required: false })
  cropSeason?: LotMetric;

  @Prop({ type: LotMetricSchema, required: false })
  moisturePercentage?: LotMetric;

  @Prop({ type: LotMetricSchema, required: false })
  brokenDamagedPercentage?: LotMetric;

  @Prop({ type: LotMetricSchema, required: false })
  kernelInShell?: LotMetric;

  @Prop({ type: LotMetricSchema, required: false })
  sizeCount?: LotMetric;

  @Prop({ type: LotMetricSchema, required: false })
  foreignMaterialPercentage?: LotMetric;

  // Quantity not sold (initially = originalQuantity; decreases when order is filled)
  @Prop({ type: Number, required: true, min: 0, default: 0 })
  availableUnits: number;

  @Prop({ type: Number, required: true, min: 0 })
  originalQuantity: number;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  listedQuantity: number;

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

  // Listing approval workflow (product UX is single-stage).
  // Partner + external: media-ready on create (approved_stage1) → pending_stage2 → approved_stage2.
  // External approve also requires admin product allotment + quantity.
  // Legacy pending_stage1 / rejected_stage1 still accepted for older rows.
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
    default: 'approved_stage1',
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

  // Legacy approval flag kept for compatibility with existing query/service logic.
  @Prop({ type: Boolean, default: false })
  stockApproved?: boolean;

  @Prop({ type: Date, required: false })
  bestBefore?: Date;

  @Prop({ type: [String], default: [], required: false })
  documents?: string[];

  // Link to latest AI quality assessment for this listing (Benchmark Suite)
  @Prop({
    type: Types.ObjectId,
    ref: 'ProductListingQualityAssessment',
    required: false,
  })
  qualityAssessmentId?: Types.ObjectId;

  // Latest computed quality score (0-100)
  @Prop({ type: Number, required: false, min: 0, max: 100 })
  qualityScore?: number;

  @Prop({ type: String, required: false, trim: true, uppercase: true })
  qualityGrade?: string;

  @Prop({ type: Boolean, required: false })
  qualityPass?: boolean;

  // Latest confidence (0-100)
  @Prop({ type: Number, required: false, min: 0, max: 100 })
  benchmarkConfidence?: number;

  @Prop({ type: Date, required: false })
  lastQualityTestedAt?: Date;

  // Flag to track if all quantity is listed on marketplace
  @Prop({ type: Boolean, default: false })
  fullyListed: boolean;

  // Date when fully listed
  @Prop({ type: Date, required: false })
  fullyListedAt?: Date;

  @Prop({
    type: String,
    enum: Object.values(ListingTradeAssistanceMode),
    default: ListingTradeAssistanceMode.DIRECT,
  })
  tradeAssistanceMode?: ListingTradeAssistanceMode;

  @Prop({
    type: String,
    enum: Object.values(ListingBrokerSource),
    required: false,
  })
  brokerSource?: ListingBrokerSource;

  @Prop({ type: Types.ObjectId, ref: 'User', required: false })
  preferredBrokerId?: Types.ObjectId;

  @Prop({ type: Date, required: false })
  tradeAssistanceUpdatedAt?: Date;

  /** Soft-delete markers. Record is retained for audit / trade history. */
  @Prop({ type: Date, required: false })
  deletedAt?: Date;

  @Prop({ type: Types.ObjectId, required: false })
  deletedBy?: Types.ObjectId;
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
ProductListingSchema.index({ preferredBrokerId: 1 });

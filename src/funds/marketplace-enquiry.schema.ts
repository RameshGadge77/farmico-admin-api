import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type MarketplaceEnquiryDocument = MarketplaceEnquiry & Document;

export type MarketplaceEnquiryRequestType = 'buy' | 'sell' | 'inquire';

@Schema({ timestamps: true, collection: 'marketplace_enquiries' })
export class MarketplaceEnquiry {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  /** buy | sell | inquire */
  @Prop({ required: true, trim: true, lowercase: true, maxlength: 20 })
  requestType: MarketplaceEnquiryRequestType;

  /**
   * Stable uniqueness key: product ObjectId when known, otherwise
   * normalized product label (e.g. "general product inquiry").
   */
  @Prop({ required: true, trim: true, maxlength: 200, index: true })
  productKey: string;

  @Prop({ type: Types.ObjectId, ref: 'Product', required: false, default: null })
  productId?: Types.ObjectId | null;

  @Prop({ required: true, trim: true, maxlength: 200 })
  productLabel: string;

  @Prop({ required: false, trim: true, maxlength: 120, default: '' })
  location?: string;

  @Prop({
    type: Types.ObjectId,
    ref: 'FundLeadForm',
    required: false,
    default: null,
  })
  leadFormId?: Types.ObjectId | null;
}

export const MarketplaceEnquirySchema =
  SchemaFactory.createForClass(MarketplaceEnquiry);

MarketplaceEnquirySchema.index(
  { userId: 1, productKey: 1, requestType: 1 },
  { unique: true },
);

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class ProductListing extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'StorageUnit', required: true })
  storageUnit: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 0, default: 0 })
  availableUnits: number;

  @Prop({ type: String, required: false })
  description?: string;

  @Prop({ type: [String], required: false, default: [] })
  images?: string[];

  @Prop({ type: Types.ObjectId, required: true })
  seller: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  createdBy: Types.ObjectId;

  @Prop({ type: String, enum: ['active', 'inactive'], default: 'active' })
  status: string;

  @Prop({ type: Boolean, default: false })
  stockApproved: boolean;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
  stockApprovedBy: Types.ObjectId;

  @Prop({ type: Boolean, required: false, default: false })
  qualityCheck?: boolean;

  @Prop({ type: Date, required: false })
  bestBefore?: Date;

  @Prop({ type: Date, required: false })
  startDate?: Date;

  @Prop({ type: Date, required: false })
  endDate?: Date;

  @Prop({ type: [String], default: [], required: false })
  documents?: string[];
}

export const ProductListingSchema =
  SchemaFactory.createForClass(ProductListing);

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Product extends Document {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  lowestTradeableUnit: number;

  @Prop({ required: false, trim: true })
  description?: string;

  @Prop({ required: true, trim: true })
  origin: string;

  @Prop({ required: true, min: 0 })
  grossWeightPerUnit: number;

  /** Assay / API percentage (0–100). Optional catalog attribute. */
  @Prop({ required: false, min: 0, max: 100 })
  apiPercent?: number;

  @Prop({ type: Types.ObjectId, ref: 'Commodity', required: true })
  commodity: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductAttribute', required: true })
  packagingUnit: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductAttribute', required: true })
  category: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductAttribute', required: true })
  qualityType: Types.ObjectId;

  @Prop({ type: [String], required: false, default: [] })
  images?: string[];

  @Prop({ type: [String], required: false, default: [] })
  videos?: string[];

  @Prop({ type: [String], required: false, default: [] })
  documents?: string[];

  @Prop({ type: Boolean, default: true })
  isActive: boolean;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: true })
  createdBy: Types.ObjectId;
}

export const ProductSchema = SchemaFactory.createForClass(Product);

function applyCommodityDisplayName(_doc: unknown, ret: Record<string, any>) {
  const commodity = ret?.commodity;
  if (commodity && typeof commodity === 'object' && commodity.name) {
    ret.name = commodity.name;
  }
  return ret;
}

ProductSchema.set('toJSON', {
  virtuals: true,
  transform: applyCommodityDisplayName,
});
ProductSchema.set('toObject', {
  virtuals: true,
  transform: applyCommodityDisplayName,
});

// Ensure indexes are created
ProductSchema.index({ commodity: 1 });
ProductSchema.index({ packagingUnit: 1 });
ProductSchema.index({ category: 1 });
ProductSchema.index({ qualityType: 1 });
ProductSchema.index({ isActive: 1 });

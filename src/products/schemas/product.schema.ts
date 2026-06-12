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

// Ensure indexes are created
ProductSchema.index({ commodity: 1 });
ProductSchema.index({ packagingUnit: 1 });
ProductSchema.index({ category: 1 });
ProductSchema.index({ qualityType: 1 });
ProductSchema.index({ isActive: 1 });

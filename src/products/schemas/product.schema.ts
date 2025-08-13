import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Product extends Document {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  lowestTradeableUnit: number;

  @Prop({ type: Types.ObjectId, ref: 'ProductAttribute', required: true })
  packagingType: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductAttribute', required: true })
  category: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductAttribute', required: true })
  qualityType: Types.ObjectId;

  @Prop({ type: [String], required: false, default: [] })
  images?: string[];

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: true })
  createdBy: Types.ObjectId;
}

export const ProductSchema = SchemaFactory.createForClass(Product);

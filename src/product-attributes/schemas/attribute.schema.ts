import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export enum AttributeType {
  PACKAGING = 'packaging',
  QUALITY = 'quality',
  CATEGORY = 'category',
}

@Schema({ timestamps: true })
export class ProductAttribute extends Document {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  value: string;

  @Prop({ required: true, enum: AttributeType })
  type: AttributeType;

  @Prop({ required: true, default: true })
  isActive: boolean;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: true })
  createdBy: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Admin' })
  updatedBy: Types.ObjectId;
}

export const ProductAttributeSchema =
  SchemaFactory.createForClass(ProductAttribute);

// Create compound index for unique values within each type
ProductAttributeSchema.index({ value: 1, type: 1 }, { unique: true });

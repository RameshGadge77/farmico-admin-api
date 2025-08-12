import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export enum PackagingType {
  BAG = 'bag',
  BOX = 'box',
  BOTTLE = 'bottle',
  CAN = 'can',
  CARTON = 'carton',
  CONTAINER = 'container',
  PACKET = 'packet',
  TUBE = 'tube',
  OTHER = 'other',
}

export enum QualityType {
  PREMIUM = 'premium',
  STANDARD = 'standard',
  BASIC = 'basic',
  ORGANIC = 'organic',
  NATURAL = 'natural',
}

export enum Category {
  POWDERED_SPICES = 'Powdered Spices',
  WHOLE_SPICES = 'Whole Spices',
  SPICE_BLENDS_MIXES = 'Spice Blends / Mixes',
  HERBS_AROMATICS = 'Herbs & Aromatics',
  SPECIALTY_PREMIUM_SPICES = 'Specialty / Premium Spices',
  PEPPER_VARIETIES = 'Pepper Varieties',
}

@Schema({ timestamps: true })
export class Product extends Document {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  lowestTradeableUnit: number;

  @Prop({ required: true, enum: PackagingType })
  packagingType: PackagingType;

  @Prop({ required: true, enum: Category })
  category: Category;

  @Prop({ required: true, enum: QualityType })
  qualityType: QualityType;

  @Prop({ type: [String], required: false, default: [] })
  images?: string[];

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: true })
  createdBy: Types.ObjectId;
}

export const ProductSchema = SchemaFactory.createForClass(Product);

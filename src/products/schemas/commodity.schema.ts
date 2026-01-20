import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Commodity extends Document {
  @Prop({ required: true, unique: true })
  name: string;

  @Prop({ required: false })
  description?: string;

  @Prop({ type: [String], required: false, default: [] })
  images?: string[];

  @Prop({ type: Boolean, default: true })
  isActive: boolean;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: true })
  createdBy: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Admin' })
  updatedBy: Types.ObjectId;
}

export const CommoditySchema = SchemaFactory.createForClass(Commodity);

// Create indexes (name already has unique index from @Prop decorator)
CommoditySchema.index({ isActive: 1 });

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Market extends Document {
  @Prop({ required: true, unique: true })
  symbol: string; // e.g., TURMERIC-AAA-25KG

  @Prop({ type: Types.ObjectId, ref: 'Product', required: true })
  productId: Types.ObjectId;

  @Prop({ type: Object })
  attributes: Record<string, any>;
}

export const MarketSchema = SchemaFactory.createForClass(Market);

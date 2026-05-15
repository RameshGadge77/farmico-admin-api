import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ timestamps: true })
export class CommodityListingInput extends Document {
  @Prop({ required: true, trim: true, uppercase: true })
  commodityCode: string;

  @Prop({ required: true, trim: true })
  listingTitle: string;

  @Prop({ type: [String], required: true })
  images: string[];

  @Prop({ type: Object, required: true, default: {} })
  observedParameters: Record<string, number>;

  @Prop({ type: Object, default: {} })
  metadata: Record<string, unknown>;

  @Prop({ type: String, default: 'submitted' })
  status: string;
}

export const CommodityListingInputSchema =
  SchemaFactory.createForClass(CommodityListingInput);

CommodityListingInputSchema.index({ commodityCode: 1 });
CommodityListingInputSchema.index({ createdAt: -1 });

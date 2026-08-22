import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class ShareLink extends Document {
  @Prop({ required: true, unique: true, index: true, trim: true })
  code: string;

  @Prop({ required: true, type: Types.ObjectId, ref: 'Product', index: true })
  productId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductListing', index: true })
  listingId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Commodity' })
  commodityId?: Types.ObjectId;
}

export const ShareLinkSchema = SchemaFactory.createForClass(ShareLink);

ShareLinkSchema.index({ productId: 1, listingId: 1 });

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Watchlist extends Document {
  @Prop({ required: true, default: [], type: [Types.ObjectId], ref: 'Product' })
  products: Types.ObjectId[];

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  user: Types.ObjectId;
}

export const WatchlistSchema = SchemaFactory.createForClass(Watchlist);

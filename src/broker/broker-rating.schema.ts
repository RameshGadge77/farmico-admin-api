import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type BrokerRatingDocument = HydratedDocument<BrokerRating>;

@Schema({ timestamps: true })
export class BrokerRating {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  brokerId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  raterUserId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'DealRoom', required: true, index: true })
  dealRoomId: Types.ObjectId;

  @Prop({ type: String, enum: ['buyer', 'seller'], required: true })
  side: 'buyer' | 'seller';

  @Prop({ type: Number, required: true, min: 1, max: 5 })
  rating: number;

  @Prop({ type: String, trim: true, maxlength: 1000 })
  comment?: string;
}

export const BrokerRatingSchema = SchemaFactory.createForClass(BrokerRating);

// One rating per (rater, deal, side) — buyer and seller each rate independently.
BrokerRatingSchema.index(
  { dealRoomId: 1, raterUserId: 1, side: 1 },
  { unique: true },
);

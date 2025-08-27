import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Trade extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Order', required: true })
  buyOrderId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order', required: true })
  sellOrderId: Types.ObjectId;

  @Prop({ required: true })
  price: number;

  @Prop({ required: true })
  quantity: number;
}

export const TradeSchema = SchemaFactory.createForClass(Trade);

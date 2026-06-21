import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type FundLeadFormDocument = FundLeadForm & Document;

@Schema({ timestamps: true })
export class FundLeadForm {
  @Prop({ type: Types.ObjectId, ref: 'User', required: false, default: null })
  userId?: Types.ObjectId | null;

  @Prop({ required: true, trim: true, maxlength: 150 })
  name: string;

  @Prop({ required: true, trim: true, maxlength: 32 })
  phoneNumber: string;

  @Prop({ required: true, trim: true, maxlength: 200 })
  email: string;

  @Prop({ required: false, trim: true, maxlength: 120, default: '' })
  city?: string;

  @Prop({ type: [String], default: [] })
  productsInterested?: string[];

  @Prop({ required: false, default: null })
  interestedInTradeFinance?: boolean | null;

  @Prop({ required: false, trim: true, maxlength: 2000, default: '' })
  description?: string;
}

export const FundLeadFormSchema = SchemaFactory.createForClass(FundLeadForm);

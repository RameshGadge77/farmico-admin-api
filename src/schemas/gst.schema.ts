import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { VerificationStatus } from 'src/verification/enum/verification-status.enum';

@Schema({ timestamps: true })
export class Gst extends Document {
  @Prop()
  gst_number: string;

  @Prop()
  number: string;

  @Prop()
  status: string;

  @Prop()
  legal_name_of_business: string;

  @Prop()
  date_of_registration: string;

  @Prop()
  centre_jurisdiction: string;

  @Prop()
  state_jurisdiction: string;

  @Prop()
  constitution_of_business: string;

  @Prop()
  tax_payer_type: string;

  @Prop()
  date_of_cancellation: string;

  @Prop()
  field_visit_conducted: string;

  @Prop({ type: [String] })
  nature_of_business_activities: string[];

  @Prop()
  legal_name: string;

  @Prop()
  address: string;

  @Prop()
  place: string;

  @Prop()
  state: string;

  @Prop()
  pincode: number;

  @Prop()
  sez: string;

  @Prop()
  aadhaar_validation: string;

  @Prop()
  e_kyc: string;

  @Prop({ type: [Object], default: [] })
  filing_status: Array<Record<string, any>>;

  @Prop()
  nature_of_core_business_activities: string;

  @Prop()
  principal_place_of_business: string;

  @Prop()
  service_details: string;

  @Prop()
  source: string;

  @Prop()
  trade_name: string;

  @Prop()
  good_details: string;

  @Prop({
    type: String,
    enum: VerificationStatus,
    default: VerificationStatus.PENDING,
  })
  verification_status: VerificationStatus;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  user: Types.ObjectId;
}

export const GstSchema = SchemaFactory.createForClass(Gst);

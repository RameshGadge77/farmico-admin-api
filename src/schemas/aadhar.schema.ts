import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { VerificationStatus } from 'src/verification/enum/verification-status.enum';

@Schema({ timestamps: true })
export class Aadhaar extends Document {
  @Prop()
  aadhaar_number: string;

  @Prop()
  age_band: string;

  @Prop()
  gender: string;

  @Prop()
  state: string;

  @Prop()
  mobile_number: string;

  @Prop({
    type: String,
    enum: VerificationStatus,
    default: VerificationStatus.PENDING,
  })
  verification_status: VerificationStatus;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  user: Types.ObjectId;
}

export const AadhaarSchema = SchemaFactory.createForClass(Aadhaar);

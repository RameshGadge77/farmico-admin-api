import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { VerificationStatus } from 'src/verification/enum/verification-status.enum';

@Schema({ timestamps: true })
export class Pan extends Document {
  @Prop()
  pan_number: string;

  @Prop()
  name: string;

  @Prop()
  last_update_date: string;

  @Prop()
  gender: string;

  @Prop({
    type: String,
    enum: VerificationStatus,
    default: VerificationStatus.PENDING,
  })
  verification_status: VerificationStatus;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  user: Types.ObjectId;
}

export const PanSchema = SchemaFactory.createForClass(Pan);

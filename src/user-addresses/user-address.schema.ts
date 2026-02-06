import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class UserAddress extends Document {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ required: false })
  contactName?: string;

  @Prop({ required: false })
  contactNumber?: string;

  // Marks the address used for user's profile (vs e.g. delivery/warehouse/etc).
  @Prop({ type: Boolean, default: false })
  personal: boolean;

  @Prop({ required: false })
  label?: string;

  @Prop({ required: false })
  line1?: string;

  @Prop({ required: false })
  line2?: string;

  @Prop({ required: false })
  city?: string;

  @Prop({ required: false })
  state?: string;

  @Prop({ required: false })
  country?: string;

  @Prop({ required: false })
  postalCode?: string;

  @Prop({ type: Boolean, default: false })
  isDefault: boolean;
}

export const UserAddressSchema = SchemaFactory.createForClass(UserAddress);

UserAddressSchema.index({ userId: 1, createdAt: -1 });
UserAddressSchema.index(
  { userId: 1, isDefault: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } },
);

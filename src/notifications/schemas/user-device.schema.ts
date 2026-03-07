import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type UserDeviceDocument = UserDevice & Document;

@Schema({ timestamps: true, collection: 'user_devices' })
export class UserDevice {
  @Prop({ type: Types.ObjectId, refPath: 'userModel', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: ['User', 'Admin'], required: true })
  userModel: 'User' | 'Admin';

  @Prop({ type: String, required: true, unique: true })
  expoPushToken: string;

  @Prop({ type: String, enum: ['ios', 'android', 'web'], required: true })
  platform: 'ios' | 'android' | 'web';

  @Prop({ type: String, required: false })
  appVersion?: string;

  @Prop({ type: String, required: false })
  deviceId?: string;

  @Prop({ type: Boolean, default: true })
  isActive: boolean;

  @Prop({ type: Date, default: Date.now })
  lastSeenAt: Date;
}

export const UserDeviceSchema = SchemaFactory.createForClass(UserDevice);

UserDeviceSchema.index({ userId: 1, userModel: 1, isActive: 1 });
UserDeviceSchema.index({ expoPushToken: 1 }, { unique: true });

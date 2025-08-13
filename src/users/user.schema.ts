import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class User extends Document {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true, unique: true })
  email: string;

  @Prop({ required: true })
  password: string;

  @Prop({
    required: true,
    enum: ['user', 'admin', 'super_admin'],
    default: 'user',
  })
  role: string;

  @Prop({
    required: true,
    enum: ['pending', 'approved', 'rejected', 'active', 'inactive'],
    default: 'pending',
  })
  status: string;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
  approvedBy: Types.ObjectId;

  @Prop({ required: false })
  companyName: string;

  @Prop({ type: [String], default: [] })
  documents: string[];

  @Prop({ type: Date })
  approvedAt: Date;

  @Prop({ type: String })
  rejectionReason: string;

  @Prop({ type: Types.ObjectId, ref: 'License', required: false })
  activeLicense: Types.ObjectId;
}

export const UserSchema = SchemaFactory.createForClass(User);

// Add virtual field to populate user's licenses
UserSchema.virtual('licenses', {
  ref: 'License',
  localField: '_id',
  foreignField: 'userId',
});

// Ensure virtual fields are serialized
UserSchema.set('toJSON', { virtuals: true });
UserSchema.set('toObject', { virtuals: true });

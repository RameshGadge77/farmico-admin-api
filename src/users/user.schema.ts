import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { Types } from 'mongoose';

export type UserDocument = HydratedDocument<User>;
@Schema({ timestamps: true })
export class User {
  @Prop({ required: false, nullable: true })
  name: string;

  @Prop({ required: false, nullable: true })
  profilePicture: string;

  @Prop({ required: false })
  fullName: string;

  @Prop({ required: false })
  dateOfBirth: Date;

  @Prop({ required: false })
  designation: string;

  @Prop({ required: false })
  panNumber: string;

  @Prop({ required: false })
  gstNumber: string;

  @Prop({ nullable: true, unique: true, sparse: true })
  email: string;

  @Prop({ nullable: true, unique: true, sparse: true })
  phone: string;

  @Prop({ required: false })
  password?: string;

  @Prop({ required: false, nullable: true, sparse: true })
  appleId?: string;

  @Prop({
    required: true,
    enum: ['user', 'admin', 'super_admin'],
    default: 'user',
  })
  role: string;

  @Prop({
    required: true,
    enum: ['pending', 'approved', 'rejected', 'active', 'inactive'],
    default: 'approved',
  })
  status: string;

  @Prop({ type: Types.ObjectId, ref: 'Admin', required: false })
  approvedBy: Types.ObjectId;

  @Prop({ required: false })
  companyName: string;

  @Prop({ required: false })
  companyType: string;

  @Prop({ type: [String], default: [] })
  documents: string[];

  @Prop({ type: Date })
  approvedAt: Date;

  @Prop({ type: String })
  rejectionReason: string;

  @Prop({ type: Types.ObjectId, ref: 'License', required: false })
  activeLicense: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Fund', required: false })
  activeFund: Types.ObjectId;

  @Prop({ type: Boolean, default: false })
  profileCompleted: boolean;

  @Prop({ type: Boolean, default: false, index: true })
  isTestUser: boolean;

  @Prop({
    type: {
      address: { type: String },
      place: { type: String },
      state: { type: String },
      pincode: { type: String },
      line1: { type: String },
      line2: { type: String },
      city: { type: String },
      country: { type: String },
      postalCode: { type: String },
    },
    required: false,
  })
  address?: {
    address?: string;
    place?: string;
    state?: string;
    pincode?: string;
    line1?: string;
    line2?: string;
    city?: string;
    country?: string;
    postalCode?: string;
  };
}

export const UserSchema = SchemaFactory.createForClass(User);

// Add virtual field to populate user's licenses
UserSchema.virtual('licenses', {
  ref: 'License',
  localField: '_id',
  foreignField: 'userId',
});

// Add virtual field to populate user's fund details
UserSchema.virtual('fundDetails', {
  ref: 'Fund',
  localField: '_id',
  foreignField: 'ownerId',
  match: { ownerModel: 'User' },
  justOne: true,
});

// Virtual field to populate user's addresses
UserSchema.virtual('addresses', {
  ref: 'UserAddress',
  localField: '_id',
  foreignField: 'userId',
});

// Virtual field for user's default address
UserSchema.virtual('defaultAddress', {
  ref: 'UserAddress',
  localField: '_id',
  foreignField: 'userId',
  match: { isDefault: true },
  justOne: true,
});

// Ensure virtual fields are serialized
UserSchema.set('toJSON', { virtuals: true });
UserSchema.set('toObject', { virtuals: true });

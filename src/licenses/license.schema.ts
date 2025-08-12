import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export enum LicenseType {
  BASIC = 'basic',
  PREMIUM = 'premium',
  ENTERPRISE = 'enterprise',
}

export enum LicenseStatus {
  ACTIVE = 'active',
  EXPIRED = 'expired',
  SUSPENDED = 'suspended',
}

@Schema({ timestamps: true })
export class License extends Document {
  @Prop({ required: true, enum: LicenseType })
  type: LicenseType;

  @Prop({ required: true, enum: LicenseStatus, default: LicenseStatus.ACTIVE })
  status: LicenseStatus;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ required: true, min: 0 })
  price: number; // License price in currency units

  @Prop({ required: true, min: 1 })
  durationInMonths: number; // License duration in months

  @Prop({ required: true })
  issueDate: Date;

  @Prop({ required: false })
  expiryDate: Date; // Automatically calculated from issueDate + durationInMonths

  @Prop({ type: String, required: false })
  documentUrl: string; // URL to uploaded license document

  @Prop({ type: String, required: false })
  notes: string;
}

export const LicenseSchema = SchemaFactory.createForClass(License);

// Pre-save hook to automatically calculate expiry date
LicenseSchema.pre('save', function (next) {
  if (this.isModified('issueDate') || this.isModified('durationInMonths')) {
    const issueDate = new Date(this.issueDate);
    const expiryDate = new Date(issueDate);
    expiryDate.setMonth(expiryDate.getMonth() + this.durationInMonths);
    this.expiryDate = expiryDate;
  }
  next();
});

// Create indexes for better performance
LicenseSchema.index({ userId: 1 });
LicenseSchema.index({ status: 1 });
LicenseSchema.index({ expiryDate: 1 });

// storage-unit.schema.ts
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ _id: false })
export class GeoLocation {
  @Prop({ type: String, enum: ['Point'], default: 'Point', required: true })
  type: string;

  @Prop({ type: [Number], required: true }) // [longitude, latitude]
  coordinates: number[];
}

@Schema({ _id: false })
export class Manager {
  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String })
  contactEmail: string;

  @Prop({ type: String })
  contactNumber: string;
}

@Schema({ _id: false })
export class DispatchPartner {
  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String })
  contactEmail: string;

  @Prop({ type: String })
  contactNumber: string;

  @Prop({ type: String })
  partnerId: string;
}

@Schema({ timestamps: true })
export class StorageUnit extends Document {
  @Prop({ type: String, unique: true, trim: true })
  storeId: string;

  @Prop({ type: String, trim: true })
  name: string;

  @Prop({ type: String, enum: ['warehouse', 'cold_storage'], required: true })
  type: string;

  @Prop({
    type: {
      line1: { type: String, required: true },
      line2: { type: String },
      city: { type: String, required: true },
      state: { type: String },
      country: { type: String, required: true },
      postalCode: { type: String },
    },
    required: true,
  })
  address: Record<string, any>;

  @Prop()
  contactEmail: string;

  @Prop()
  contactNumber: string;

  @Prop({ type: GeoLocation })
  geoLocation: GeoLocation;

  @Prop({ type: Manager })
  manager: Manager;

  @Prop({
    type: {
      unit: {
        type: String,
        enum: ['kg', 'liters', 'cubic_meters', 'units'],
        default: 'units',
      },
      total: { type: Number, required: false },
    },
    required: false,
  })
  capacity?: Record<string, any>;

  @Prop({
    type: {
      unit: {
        type: String,
        enum: ['kg', 'liters', 'cubic_meters', 'units'],
        default: 'units',
      },
      amount: { type: Number, default: 0, min: 0 },
    },
    default: { unit: 'units', amount: 0 },
  })
  utilizedStorage: Record<string, any>;

  @Prop([
    { skuId: { type: String, required: true }, maxQuantity: { type: Number } },
  ])
  supportedSkus: Array<Record<string, any>>;

  @Prop({ type: [DispatchPartner] })
  dispatchPartners: DispatchPartner[];
}

export const StorageUnitSchema = SchemaFactory.createForClass(StorageUnit);

// Geospatial index
StorageUnitSchema.index({ geoLocation: '2dsphere' });

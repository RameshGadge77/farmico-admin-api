import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Dispatch extends Document {
  @Prop({ type: String, required: true, unique: true })
  dispatchId: string;
  @Prop({ type: Types.ObjectId, ref: 'Order', required: true })
  orderId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, refPath: 'buyerModel', required: true })
  buyer: Types.ObjectId;

  @Prop({ type: String, required: true, enum: ['User', 'Admin'] })
  buyerModel: string;

  @Prop({ type: Types.ObjectId, refPath: 'sellerModel', required: true })
  seller: Types.ObjectId;

  @Prop({ type: String, required: true, enum: ['User', 'Admin'] })
  sellerModel: string;

  @Prop({
    type: {
      line1: String,
      line2: String,
      city: String,
      state: String,
      country: String,
      postalCode: String,
    },
    required: true,
  })
  deliveryAddress: Record<string, any>;

  @Prop({ type: String, required: true })
  sku: string;

  @Prop({ type: Number, required: true })
  quantity: number;

  @Prop({ type: Number, required: true })
  price: number;

  @Prop({
    type: String,
    enum: ['pending', 'dispatched', 'delivered', 'cancelled'],
    default: 'pending',
  })
  status: string;

  // Storage/Warehouse information
  @Prop({ type: String })
  warehouseLocation: string;

  @Prop({ type: String })
  storageUnit: string;

  // References to atomic orders that created this dispatch
  @Prop({ type: [Types.ObjectId], ref: 'AtomicOrder' })
  atomicOrderIds: Types.ObjectId[];

  // For future invoice extension
  @Prop({ type: Types.ObjectId, ref: 'Invoice', required: false })
  invoiceId?: Types.ObjectId;

  @Prop({ type: String, required: false })
  tradeReference?: string;

  @Prop({ type: String, required: false })
  notes?: string;
}

export const DispatchSchema = SchemaFactory.createForClass(Dispatch);

// Prevent auto-indexing to avoid conflicts
DispatchSchema.set('autoIndex', false);

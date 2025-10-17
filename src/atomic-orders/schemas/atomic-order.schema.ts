import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export enum AtomicOrderStatus {
  PENDING = 'pending',
  READY_FOR_DISPATCH = 'ready_for_dispatch',
  DISPATCHED = 'dispatched',
  CANCELLED = 'cancelled',
}

@Schema({ timestamps: true })
export class AtomicOrder extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Trade', required: true })
  tradeId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order', required: true })
  buyOrderId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order', required: true })
  sellOrderId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, refPath: 'buyerModel', required: true })
  buyer: Types.ObjectId;

  @Prop({ type: String, required: true, enum: ['User', 'Admin'] })
  buyerModel: string;

  @Prop({ type: Types.ObjectId, refPath: 'sellerModel', required: true })
  seller: Types.ObjectId;

  @Prop({ type: String, required: true, enum: ['User', 'Admin'] })
  sellerModel: string;

  @Prop({ type: String, required: true })
  symbol: string;

  @Prop({ type: Number, required: true })
  quantity: number;

  @Prop({ type: Number, required: true })
  price: number;

  // Storage/Warehouse information - key for grouping
  @Prop({ type: String, required: true })
  storageUnit: string; // e.g., "warehouse_A", "storage_unit_B"

  @Prop({ type: String, required: true })
  warehouseLocation: string; // e.g., "Mumbai", "Delhi"

  // Seller's storage information
  @Prop({ type: String })
  sellerWarehouse: string;

  @Prop({ type: String })
  sellerStorageUnit: string;

  @Prop({
    type: String,
    enum: Object.values(AtomicOrderStatus),
    default: AtomicOrderStatus.PENDING,
  })
  status: AtomicOrderStatus;

  // Reference to dispatch when grouped
  @Prop({ type: Types.ObjectId, ref: 'Dispatch' })
  dispatchId: Types.ObjectId;

  // Grouping identifier for dispatch consolidation
  @Prop({ type: String })
  dispatchGroupId: string; // Generated based on warehouse + storage unit

  @Prop({ type: Date })
  dispatchReadyAt: Date;

  @Prop({ type: Date })
  dispatchedAt: Date;

  @Prop({ type: String })
  notes: string;

  // Track original allocations when this atomic order represents consolidated listings
  @Prop({ type: [Object] })
  consolidatedFrom: any[];
}

export const AtomicOrderSchema = SchemaFactory.createForClass(AtomicOrder);

// Index for efficient querying by storage location and status
AtomicOrderSchema.index({ storageUnit: 1, warehouseLocation: 1, status: 1 });
AtomicOrderSchema.index({ dispatchGroupId: 1 });
AtomicOrderSchema.index({ seller: 1, status: 1 });
AtomicOrderSchema.index({ tradeId: 1 });
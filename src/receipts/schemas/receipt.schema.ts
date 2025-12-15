import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Receipt extends Document {
  @Prop({ type: String, required: true, unique: true })
  receiptNumber: string;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: Date, default: Date.now })
  receiptDate: Date;

  @Prop({
    type: [
      {
        productListingId: {
          type: Types.ObjectId,
          ref: 'ProductListing',
          required: true,
        },
        productId: { type: Types.ObjectId, ref: 'Product', required: true },
        quantity: { type: Number, required: true, min: 0 },
        pricePerUnit: { type: Number, required: true, min: 0 },
        totalPrice: { type: Number, required: true, min: 0 },
        storageUnitId: {
          type: Types.ObjectId,
          ref: 'StorageUnit',
          required: true,
        },
        description: { type: String, required: false },
      },
    ],
    default: [],
  })
  items: Array<{
    productListingId: Types.ObjectId;
    productId: Types.ObjectId;
    quantity: number;
    pricePerUnit: number;
    totalPrice: number;
    storageUnitId: Types.ObjectId;
    description?: string;
  }>;

  @Prop({ type: Number, default: 0, min: 0 })
  totalAmount: number;

  @Prop({ type: Number, default: 0, min: 0 })
  totalQuantity: number;

  @Prop({
    type: String,
    enum: ['draft', 'confirmed', 'cancelled'],
    default: 'draft',
  })
  status: string;

  @Prop({ type: String, required: false })
  notes: string;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: false })
  updatedBy: Types.ObjectId;
}

export const ReceiptSchema = SchemaFactory.createForClass(Receipt);

// Indexes for better performance
ReceiptSchema.index({ receiptNumber: 1 });
ReceiptSchema.index({ userId: 1 });
ReceiptSchema.index({ status: 1 });
ReceiptSchema.index({ receiptDate: -1 });

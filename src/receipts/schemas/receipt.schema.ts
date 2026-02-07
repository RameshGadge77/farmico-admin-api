import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Receipt extends Document {
  @Prop({ type: String, required: true, unique: true })
  receiptNumber: string;

  @Prop({ type: String, required: false })
  phoneNumber: string;

  @Prop({ type: Date, default: Date.now })
  receiptDate: Date;

  @Prop({
    type: [
      {
        productId: { type: Types.ObjectId, ref: 'Product', required: true },
        quantity: { type: Number, required: true, min: 0 },
        storageUnitId: {
          type: Types.ObjectId,
          ref: 'StorageUnit',
          required: true,
        },
      },
    ],
    default: [],
  })
  items: Array<{
    productId: Types.ObjectId;
    quantity: number;
    storageUnitId: Types.ObjectId;
  }>;

  @Prop({ type: Number, default: 0, min: 0 })
  totalQuantity: number;

  // Track the SKU generated from this receipt (ONE SKU per receipt)
  @Prop({ type: String, required: false })
  generatedSkuId?: string;

  @Prop({ type: Number, default: 0, min: 0 })
  listedQuantity: number;

  @Prop({ type: Boolean, default: false })
  isFullyListed: boolean;

  @Prop({
    type: String,
    enum: ['draft', 'confirmed', 'cancelled', 'fully_listed'],
    default: 'draft',
  })
  status: string;

  @Prop({ type: Types.ObjectId, ref: 'User', required: false })
  createdBy: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: false })
  updatedBy: Types.ObjectId;
}

export const ReceiptSchema = SchemaFactory.createForClass(Receipt);

// Indexes for better performance
ReceiptSchema.index({ userId: 1 });
ReceiptSchema.index({ status: 1 });
ReceiptSchema.index({ receiptDate: -1 });
ReceiptSchema.index({ generatedSkuId: 1 });

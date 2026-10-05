import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { MetaConnectionStatus } from '../constants/meta.constants';

export type MetaConnectionDocument = MetaConnection & Document;

@Schema({ timestamps: true, collection: 'meta_connections' })
export class MetaConnection {
  @Prop({ type: Types.ObjectId, refPath: 'ownerModel', required: true })
  ownerId: Types.ObjectId;

  @Prop({ type: String, enum: ['User', 'Admin'], required: true, default: 'Admin' })
  ownerModel: 'User' | 'Admin';

  @Prop({ type: String })
  businessId?: string;

  @Prop({ type: String })
  businessName?: string;

  @Prop({ type: String })
  metaAppId?: string;

  /** AES-GCM encrypted access token. Never expose in API responses. */
  @Prop({ type: String, select: false })
  accessTokenEncrypted?: string;

  @Prop({ type: Date })
  tokenExpiresAt?: Date;

  @Prop({
    type: String,
    enum: Object.values(MetaConnectionStatus),
    default: MetaConnectionStatus.DISCONNECTED,
  })
  connectionStatus: MetaConnectionStatus;

  @Prop({ type: [String], default: [] })
  scopes: string[];

  @Prop({ type: String })
  lastError?: string;

  @Prop({ type: Boolean, default: true })
  isActive: boolean;
}

export const MetaConnectionSchema = SchemaFactory.createForClass(MetaConnection);

MetaConnectionSchema.index({ ownerId: 1, ownerModel: 1 });
MetaConnectionSchema.index({ businessId: 1 });
MetaConnectionSchema.index({ connectionStatus: 1 });

import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export const APP_VERSION_CONFIG_KEY = 'default';

@Schema({ timestamps: true, collection: 'app_version_configs' })
export class AppVersionConfig extends Document {
  @Prop({ required: true, unique: true, default: APP_VERSION_CONFIG_KEY })
  key: string;

  @Prop({ default: '0.0.0' })
  iosMinVersion: string;

  @Prop({ default: '0.0.0' })
  iosLatestVersion: string;

  @Prop({ default: '' })
  iosStoreUrl: string;

  @Prop({ default: '0.0.0' })
  iosTestflightMinVersion: string;

  @Prop({ default: '0.0.0' })
  iosTestflightLatestVersion: string;

  @Prop({ default: '' })
  iosTestflightUrl: string;

  @Prop({ default: '0.0.0' })
  androidMinVersion: string;

  @Prop({ default: '0.0.0' })
  androidLatestVersion: string;

  @Prop({ default: '' })
  androidStoreUrl: string;

  @Prop({ default: '0.0.0' })
  androidInternalMinVersion: string;

  @Prop({ default: '0.0.0' })
  androidInternalLatestVersion: string;

  @Prop({ type: Types.ObjectId, ref: 'Admin' })
  updatedBy?: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export const AppVersionConfigSchema =
  SchemaFactory.createForClass(AppVersionConfig);

export type AppVersionConfigDocument = AppVersionConfig & Document;

export type ResolvedAppVersionConfig = {
  iosMinVersion: string;
  iosLatestVersion: string;
  iosStoreUrl: string;
  iosTestflightMinVersion: string;
  iosTestflightLatestVersion: string;
  iosTestflightUrl: string;
  androidMinVersion: string;
  androidLatestVersion: string;
  androidStoreUrl: string;
  androidInternalMinVersion: string;
  androidInternalLatestVersion: string;
  updatedAt?: Date;
  updatedBy?: string;
};

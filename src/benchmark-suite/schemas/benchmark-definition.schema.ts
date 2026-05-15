import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ _id: false })
export class BenchmarkParameter {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, min: 0, max: 100 })
  weight: number;
}

export const BenchmarkParameterSchema =
  SchemaFactory.createForClass(BenchmarkParameter);

@Schema({ timestamps: true })
export class BenchmarkDefinition extends Document {
  @Prop({ required: true, trim: true })
  commodityName: string;

  @Prop({ required: true, unique: true, trim: true, uppercase: true })
  commodityCode: string;

  @Prop({ type: Number, default: 100, min: 1, max: 100 })
  baseQualityScore: number;

  @Prop({ type: [String], default: [] })
  referenceImages: string[];

  @Prop({ type: [String], default: [] })
  referenceDocuments: string[];

  @Prop({ type: [BenchmarkParameterSchema], required: true })
  parameters: BenchmarkParameter[];

  @Prop({ default: true })
  isActive: boolean;
}

export const BenchmarkDefinitionSchema =
  SchemaFactory.createForClass(BenchmarkDefinition);

BenchmarkDefinitionSchema.index({ commodityCode: 1 }, { unique: true });
BenchmarkDefinitionSchema.index({ isActive: 1 });

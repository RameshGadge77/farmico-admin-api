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

@Schema({ _id: false })
export class GradeDefinition {
  @Prop({ required: true, trim: true, uppercase: true })
  grade: string;

  @Prop({ required: false, trim: true })
  qualityStandard?: string;

  @Prop({ type: [String], default: [] })
  qualityParameters: string[];

  @Prop({ type: [String], default: [] })
  toleranceBands: string[];

  @Prop({ type: [String], default: [] })
  rejectionCriteria: string[];
}

export const GradeDefinitionSchema =
  SchemaFactory.createForClass(GradeDefinition);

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

  @Prop({ type: [GradeDefinitionSchema], default: [] })
  gradeDefinitions: GradeDefinition[];

  @Prop({ default: true })
  isActive: boolean;
}

export const BenchmarkDefinitionSchema =
  SchemaFactory.createForClass(BenchmarkDefinition);

BenchmarkDefinitionSchema.index({ commodityCode: 1 }, { unique: true });
BenchmarkDefinitionSchema.index({ isActive: 1 });

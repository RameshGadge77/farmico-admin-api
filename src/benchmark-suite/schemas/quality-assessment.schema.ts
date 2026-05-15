import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ _id: false })
export class ParameterScore {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true })
  weight: number;

  @Prop({ required: true })
  observed: number;

  @Prop({ required: true })
  target: number;

  @Prop({ required: true })
  score: number;
}

export const ParameterScoreSchema = SchemaFactory.createForClass(ParameterScore);

@Schema({ timestamps: true })
export class QualityAssessment extends Document {
  @Prop({ type: Types.ObjectId, ref: 'CommodityListingInput', required: true })
  listingId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'BenchmarkDefinition', required: true })
  benchmarkId: Types.ObjectId;

  @Prop({ required: true, trim: true, uppercase: true })
  commodityCode: string;

  @Prop({ type: [ParameterScoreSchema], default: [] })
  parameterScores: ParameterScore[];

  @Prop({ required: true, min: 0, max: 100 })
  qualityScore: number;

  @Prop({ required: true, min: 0, max: 100 })
  benchmarkConfidence: number;

  @Prop({ required: true, default: 'v1-simulated-vision' })
  modelVersion: string;

  @Prop({ type: String, default: 'completed' })
  status: string;

  @Prop({ type: Object, default: {} })
  summary: Record<string, unknown>;
}

export const QualityAssessmentSchema =
  SchemaFactory.createForClass(QualityAssessment);

QualityAssessmentSchema.index({ listingId: 1 });
QualityAssessmentSchema.index({ benchmarkId: 1 });
QualityAssessmentSchema.index({ commodityCode: 1, createdAt: -1 });

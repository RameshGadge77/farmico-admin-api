import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ _id: false })
export class ListingParameterScore {
  @Prop({ required: true })
  name: string;

  @Prop({ required: true, min: 0, max: 100 })
  weight: number;

  // Score 0..100 for this parameter
  @Prop({ required: true, min: 0, max: 100 })
  score: number;
}

export const ListingParameterScoreSchema = SchemaFactory.createForClass(
  ListingParameterScore,
);

@Schema({ timestamps: true })
export class ProductListingQualityAssessment extends Document {
  @Prop({
    type: Types.ObjectId,
    ref: 'ProductListing',
    required: true,
    index: true,
  })
  productListingId: Types.ObjectId;

  @Prop({ required: true, trim: true, uppercase: true })
  commodityCode: string;

  @Prop({ type: [ListingParameterScoreSchema], default: [] })
  parameterScores: ListingParameterScore[];

  @Prop({ required: false, trim: true, uppercase: true })
  gradeOutcome?: string;

  @Prop({ type: Date, required: false })
  inspectionDate?: Date;

  @Prop({ required: false, trim: true })
  graderName?: string;

  @Prop({ type: Boolean, required: false })
  passFailFlag?: boolean;

  @Prop({ type: [String], default: [] })
  photos?: string[];

  @Prop({ type: String, required: false })
  notes?: string;

  @Prop({ required: true, min: 0, max: 100 })
  qualityScore: number;

  @Prop({ required: true, min: 0, max: 100 })
  benchmarkConfidence: number;

  @Prop({ type: String, default: 'manual' })
  aiModel: string;

  // Raw model response for debugging / audit
  @Prop({ type: Object, default: {} })
  rawModelResponse: Record<string, unknown>;

  @Prop({ type: String, default: 'completed' })
  status: string;

  @Prop({ type: String, default: 'manual_inspection' })
  source: string;
}

export const ProductListingQualityAssessmentSchema =
  SchemaFactory.createForClass(ProductListingQualityAssessment);

ProductListingQualityAssessmentSchema.index({
  commodityCode: 1,
  createdAt: -1,
});

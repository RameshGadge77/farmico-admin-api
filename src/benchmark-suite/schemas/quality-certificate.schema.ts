import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

@Schema({ timestamps: true })
export class QualityCertificate extends Document {
  @Prop({
    type: Types.ObjectId,
    ref: 'QualityAssessment',
    required: false,
  })
  assessmentId?: Types.ObjectId;

  @Prop({
    type: Types.ObjectId,
    ref: 'ProductListingQualityAssessment',
    required: false,
  })
  productListingAssessmentId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductListing', required: false })
  productListingId?: Types.ObjectId;

  @Prop({ type: String, default: 'benchmark_assessment' })
  sourceType: 'benchmark_assessment' | 'product_listing_assessment';

  @Prop({ required: true, unique: true })
  certificateNumber: string;

  @Prop({ required: true })
  commodityCode: string;

  @Prop({ required: true })
  qualityScore: number;

  @Prop({ required: true })
  benchmarkConfidence: number;

  @Prop({ required: true })
  issuedAt: Date;

  @Prop({ default: 'https://famico.example/certificates/template-v1' })
  templateRef: string;

  @Prop({ type: Object, default: {} })
  commodityDetails: Record<string, unknown>;

  @Prop({ required: false, trim: true, uppercase: true })
  gradeOutcome?: string;

  @Prop({ type: Boolean, required: false })
  passFailFlag?: boolean;

  @Prop({ required: false, trim: true })
  graderName?: string;

  @Prop({ type: Date, required: false })
  inspectionDate?: Date;

  @Prop({ required: false, type: String })
  notes?: string;

  @Prop({ type: [String], default: [] })
  photos?: string[];

  @Prop({ type: Object, default: {} })
  assessmentSummary: Record<string, unknown>;
}

export const QualityCertificateSchema =
  SchemaFactory.createForClass(QualityCertificate);

QualityCertificateSchema.index({ certificateNumber: 1 }, { unique: true });
// Partial unique indexes: multiple docs may omit these fields; sparse+unique still
// collides on explicit null — only enforce uniqueness when an ObjectId is present.
QualityCertificateSchema.index(
  { assessmentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      assessmentId: { $exists: true, $type: 'objectId' },
    },
  },
);
QualityCertificateSchema.index(
  { productListingAssessmentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      productListingAssessmentId: { $exists: true, $type: 'objectId' },
    },
  },
);

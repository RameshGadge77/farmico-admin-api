import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type BrokerProfileDocument = HydratedDocument<BrokerProfile>;

@Schema({ _id: false })
export class BrokerReference {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ trim: true })
  phone?: string;

  @Prop({ trim: true })
  relationshipOrContext?: string;

  @Prop({ trim: true })
  city?: string;
}

const BrokerReferenceSchema = SchemaFactory.createForClass(BrokerReference);

/**
 * Broker onboarding checklist (post broker-license purchase).
 * Kept separate from User so core user profile-completion stays unchanged.
 */
@Schema({ timestamps: true })
export class BrokerProfile {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId: Types.ObjectId;

  /** KYC — checklist item */
  @Prop({ type: Boolean, default: false })
  kycCompleted?: boolean;

  /** City tagging */
  @Prop({ type: [String], default: [] })
  taggedCities?: string[];

  /** Commodity specialization */
  @Prop({ type: [String], default: [] })
  commoditySpecializations?: string[];

  /** Years in market */
  @Prop({ type: Number, min: 0, max: 120 })
  yearsInMarket?: number;

  /**
   * Business details (narrative). GST may already exist on User;
   * use gstNumber / noGstDeclaration when capturing broker-specific GST.
   */
  @Prop({ trim: true })
  businessDetailsSummary?: string;

  @Prop({ trim: true })
  gstNumber?: string;

  @Prop({ type: Boolean, default: false })
  noGstDeclaration?: boolean;

  @Prop({ type: [BrokerReferenceSchema], default: [] })
  references?: BrokerReference[];

  /** Bank details — optional for later use */
  @Prop({ trim: true })
  bankName?: string;

  @Prop({ trim: true })
  bankAccountNumber?: string;

  @Prop({ trim: true })
  bankIfsc?: string;

  /** Reputation checks */
  @Prop({ type: Boolean, default: false })
  reputationCheckCompleted?: boolean;

  @Prop({ type: [String], default: [] })
  languagesHandled?: string[];

  /** Dispute history review */
  @Prop({ type: Boolean, default: false })
  disputeHistoryReviewAcknowledged?: boolean;

  /** Broker onboarding agreement acceptance */
  @Prop({ type: Date })
  brokerOnboardingAgreementAcceptedAt?: Date;

  /** Shown on broker directory / operations header */
  @Prop({ type: Boolean, default: true })
  isAvailable?: boolean;

  /** Default commission % charged per completed deal (e.g. 0.20 = 0.20%) */
  @Prop({ type: Number, min: 0, max: 100, default: 1, required: true })
  defaultCommissionRatePercent?: number;

  /** Last measured broker response speed in minutes */
  @Prop({ type: Number, min: 0, default: 0 })
  latestResponseSpeedMinutes?: number;

  /** Rolling average response speed in minutes */
  @Prop({ type: Number, min: 0, default: 0 })
  averageResponseSpeedMinutes?: number;

  /** Number of response speed samples recorded */
  @Prop({ type: Number, min: 0, default: 0 })
  responseSpeedSampleCount?: number;
}

export const BrokerProfileSchema = SchemaFactory.createForClass(BrokerProfile);

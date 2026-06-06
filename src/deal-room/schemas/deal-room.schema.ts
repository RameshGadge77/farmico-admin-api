import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export enum DealRoomStatus {
  OPEN = 'open',
  IN_NEGOTIATION = 'in_negotiation',
  AGREEMENT_PENDING = 'agreement_pending',
  AGREED = 'agreed',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
  DISPUTED = 'disputed',
}

export enum BrokerAssignmentMode {
  DIRECT = 'direct',
  SELLER_SIDE = 'seller_side',
  BUYER_SIDE = 'buyer_side',
  BOTH_SIDES = 'both_sides',
  COMMON_INTRODUCING = 'common_introducing',
}

export enum DealRoomParticipantRole {
  BUYER = 'buyer',
  SELLER = 'seller',
  BUYER_BROKER = 'buyer_broker',
  SELLER_BROKER = 'seller_broker',
  COMMON_BROKER = 'common_broker',
}

export enum DealRoomParticipantStatus {
  INVITED = 'invited',
  ACCEPTED = 'accepted',
  REJECTED = 'rejected',
  REMOVED = 'removed',
}

export enum DealRoomBrokerSide {
  BUYER = 'buyer',
  SELLER = 'seller',
  COMMON = 'common',
}

export enum DealRoomCommissionMode {
  BUYER_PAYS = 'buyer_pays',
  SELLER_PAYS = 'seller_pays',
  SPLIT = 'split',
  EACH_SIDE_PAYS_OWN_BROKER = 'each_side_pays_own_broker',
  FARMICO_DEFINED = 'farmico_defined',
}

export enum DealRoomCommissionStatus {
  PROPOSED = 'proposed',
  CONFIRMED = 'confirmed',
  WAIVED = 'waived',
  PAID = 'paid',
}

/** Manual brokerage payment tracking (buyer/seller marks paid on platform). */
export enum BrokerCommissionPaymentStatus {
  PENDING = 'pending',
  PAID = 'paid',
  MANUAL_APPROVAL = 'manual_approval',
}

/** Broker commission lifecycle for dashboard / deal room UI. */
export enum BrokerCommissionTrigger {
  PENDING_ACCEPTANCE = 'pending_acceptance',
  DEAL_ONGOING = 'deal_ongoing',
  DEAL_COMPLETED = 'deal_completed',
  MANUAL_APPROVAL = 'manual_approval',
}

export enum BrokerCoordinationStatus {
  PENDING_BROKER_ACCEPTANCE = 'pending_broker_acceptance',
  COORDINATING = 'coordinating',
  COORDINATION_COMPLETE = 'coordination_complete',
  BROKER_REJECTED = 'broker_rejected',
}

export enum CoordinationChecklistStatus {
  PENDING = 'pending',
  ACTIVE = 'active',
  DONE = 'done',
  PICKED_UP = 'picked_up',
  IN_TRANSIT = 'in_transit',
  DELIVERED = 'delivered',
}

export enum CoordinationAssigneeRole {
  BUYER = 'buyer',
  SELLER = 'seller',
  BUYER_BROKER = 'buyer_broker',
  SELLER_BROKER = 'seller_broker',
  ADMIN = 'admin',
}

export enum DealRoomMessageType {
  NOTE = 'note',
  NEGOTIATION = 'negotiation',
  SYSTEM = 'system',
}

@Schema({ _id: false })
export class DealRoomParticipant {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(DealRoomParticipantRole),
    required: true,
  })
  role: DealRoomParticipantRole;

  @Prop({
    type: String,
    enum: Object.values(DealRoomParticipantStatus),
    default: DealRoomParticipantStatus.INVITED,
  })
  status: DealRoomParticipantStatus;

  @Prop({ type: Date })
  respondedAt?: Date;

  @Prop({ type: String })
  notes?: string;
}

@Schema({ _id: false })
export class BrokerAssignmentHistory {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  brokerId: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(DealRoomBrokerSide),
    required: true,
  })
  side: DealRoomBrokerSide;

  @Prop({
    type: String,
    enum: Object.values(DealRoomParticipantRole),
    required: true,
  })
  role: DealRoomParticipantRole;

  @Prop({
    type: String,
    enum: Object.values(DealRoomParticipantStatus),
    default: DealRoomParticipantStatus.INVITED,
  })
  status: DealRoomParticipantStatus;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  assignedBy?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order' })
  assignedFromOrderId?: Types.ObjectId;

  @Prop({ type: Date, default: Date.now })
  assignedAt: Date;

  @Prop({ type: Date })
  respondedAt?: Date;

  @Prop({ type: String })
  notes?: string;
}

@Schema({ _id: false })
export class DealRoomCommission {
  @Prop({
    type: String,
    enum: Object.values(DealRoomCommissionMode),
    default: DealRoomCommissionMode.FARMICO_DEFINED,
  })
  mode: DealRoomCommissionMode;

  @Prop({ type: Number, min: 0 })
  buyerBrokerRate?: number;

  @Prop({ type: Number, min: 0 })
  sellerBrokerRate?: number;

  @Prop({ type: Number, min: 0 })
  flatAmount?: number;

  @Prop({ type: String, default: 'INR' })
  currency?: string;

  @Prop({
    type: String,
    enum: Object.values(DealRoomCommissionStatus),
    default: DealRoomCommissionStatus.PROPOSED,
  })
  status: DealRoomCommissionStatus;

  @Prop({ type: String })
  notes?: string;
}

@Schema({ _id: false })
export class DealRoomMessage {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  senderId: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(DealRoomParticipantRole),
    required: true,
  })
  senderRole: DealRoomParticipantRole;

  @Prop({
    type: String,
    enum: Object.values(DealRoomMessageType),
    default: DealRoomMessageType.NOTE,
  })
  type: DealRoomMessageType;

  @Prop({ type: String, required: true, maxlength: 4000 })
  message: string;

  @Prop({ type: Date, default: Date.now })
  createdAt: Date;
}

@Schema({ _id: false })
export class BrokerSideCommission {
  @Prop({ type: Number, min: 0 })
  ratePercent?: number;

  @Prop({ type: Number, min: 0 })
  amount?: number;

  @Prop({ type: String, default: 'INR' })
  currency?: string;

  @Prop({
    type: String,
    enum: Object.values(BrokerCommissionPaymentStatus),
    default: BrokerCommissionPaymentStatus.PENDING,
  })
  paymentStatus: BrokerCommissionPaymentStatus;

  @Prop({ type: String, default: BrokerCommissionTrigger.DEAL_ONGOING })
  trigger?: string;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  paymentUpdatedBy?: Types.ObjectId;

  @Prop({ type: Date })
  paymentUpdatedAt?: Date;

  @Prop({ type: String, maxlength: 1000 })
  paymentNotes?: string;
}

@Schema({ _id: false })
export class CoordinationChecklistItem {
  @Prop({ type: String, required: true })
  key: string;

  @Prop({ type: String, required: true })
  label: string;

  @Prop({
    type: String,
    enum: Object.values(CoordinationAssigneeRole),
    required: true,
  })
  assigneeRole: CoordinationAssigneeRole;

  @Prop({ type: String })
  assigneeLabel?: string;

  @Prop({
    type: String,
    enum: Object.values(CoordinationChecklistStatus),
    default: CoordinationChecklistStatus.PENDING,
  })
  status: CoordinationChecklistStatus;

  @Prop({ type: Date })
  updatedAt?: Date;
}

@Schema({ _id: false })
export class DealRoomDocument {
  @Prop({ type: String, required: true })
  name: string;

  @Prop({ type: String, required: true })
  url: string;

  @Prop({ type: String })
  documentType?: string;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  uploadedBy: Types.ObjectId;

  @Prop({ type: Date, default: Date.now })
  uploadedAt: Date;
}

@Schema({ timestamps: true })
export class DealRoom extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Trade' })
  tradeId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order' })
  buyOrderId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Order' })
  sellOrderId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Product' })
  productId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'ProductListing' })
  productListingId?: Types.ObjectId;

  @Prop({ type: String })
  symbol?: string;

  @Prop({ type: String })
  skuId?: string;

  @Prop({ type: Number, min: 0 })
  quantity?: number;

  @Prop({ type: Number, min: 0 })
  price?: number;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  buyerId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  sellerId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  buyerBrokerId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  sellerBrokerId?: Types.ObjectId;

  /** Pending buyer-side broker until they accept the deal room invite. */
  @Prop({ type: Types.ObjectId, ref: 'User' })
  invitedBuyerBrokerId?: Types.ObjectId;

  /** Pending seller-side broker until they accept the deal room invite. */
  @Prop({ type: Types.ObjectId, ref: 'User' })
  invitedSellerBrokerId?: Types.ObjectId;

  /** Pending common broker until they accept the deal room invite. */
  @Prop({ type: Types.ObjectId, ref: 'User' })
  invitedCommonBrokerId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  commonBrokerId?: Types.ObjectId;

  @Prop({
    type: String,
    enum: Object.values(BrokerAssignmentMode),
    required: true,
  })
  assignmentMode: BrokerAssignmentMode;

  @Prop({
    type: String,
    enum: Object.values(DealRoomStatus),
    default: DealRoomStatus.OPEN,
  })
  status: DealRoomStatus;

  @Prop({ type: [DealRoomParticipant], default: [] })
  participants: DealRoomParticipant[];

  @Prop({ type: [BrokerAssignmentHistory], default: [] })
  brokerAssignmentHistory: BrokerAssignmentHistory[];

  @Prop({ type: DealRoomCommission, default: () => ({}) })
  commission: DealRoomCommission;

  /** Display id e.g. D-2841 */
  @Prop({ type: String, index: true })
  dealCode?: string;

  @Prop({
    type: String,
    enum: Object.values(BrokerCoordinationStatus),
    default: BrokerCoordinationStatus.PENDING_BROKER_ACCEPTANCE,
  })
  brokerCoordinationStatus: BrokerCoordinationStatus;

  @Prop({ type: BrokerSideCommission })
  buyerBrokerCommission?: BrokerSideCommission;

  @Prop({ type: BrokerSideCommission })
  sellerBrokerCommission?: BrokerSideCommission;

  @Prop({ type: [CoordinationChecklistItem], default: [] })
  coordinationChecklist: CoordinationChecklistItem[];

  @Prop({ type: Date })
  coordinationCompletedAt?: Date;

  @Prop({ type: [DealRoomMessage], default: [] })
  messages: DealRoomMessage[];

  @Prop({ type: [DealRoomDocument], default: [] })
  documents: DealRoomDocument[];

  @Prop({ type: [String], default: [] })
  responsibilities: string[];

  @Prop({ type: String, maxlength: 256 })
  title?: string;

  @Prop({ type: String, maxlength: 4000 })
  notes?: string;

  @Prop({ type: Date })
  agreementAcceptedAt?: Date;

  @Prop({ type: Date })
  closedAt?: Date;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;
}

export const DealRoomSchema = SchemaFactory.createForClass(DealRoom);

DealRoomSchema.index({ buyerId: 1, status: 1, createdAt: -1 });
DealRoomSchema.index({ sellerId: 1, status: 1, createdAt: -1 });
DealRoomSchema.index({ buyerBrokerId: 1, status: 1, createdAt: -1 });
DealRoomSchema.index({ sellerBrokerId: 1, status: 1, createdAt: -1 });
DealRoomSchema.index({ invitedBuyerBrokerId: 1, status: 1, createdAt: -1 });
DealRoomSchema.index({ invitedSellerBrokerId: 1, status: 1, createdAt: -1 });
DealRoomSchema.index({ invitedCommonBrokerId: 1, status: 1, createdAt: -1 });
DealRoomSchema.index({ commonBrokerId: 1, status: 1, createdAt: -1 });
DealRoomSchema.index({ tradeId: 1 }, { sparse: true });

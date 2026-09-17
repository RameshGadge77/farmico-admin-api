import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DealRoomService } from '../deal-room/deal-room.service';
import {
  isSideChecklistComplete,
  resolveBrokerCommissionTrigger,
  getSideCompletion,
} from '../deal-room/deal-room-coordination.helper';
import {
  BrokerCommissionPaymentStatus,
  BrokerCommissionTrigger,
  BrokerCoordinationStatus,
  DealRoom,
  DealRoomParticipantRole,
  DealRoomParticipantStatus,
  DealRoomStatus,
} from '../deal-room/schemas/deal-room.schema';
import { resolveProductDisplayName } from '../common/product-display-name';
import { BrokerService } from './broker.service';
import { BrokerProfile } from './broker-profile.schema';
import { User } from '../users/user.schema';
import { Product } from '../products/schemas/product.schema';
import { ProductListing } from '../products/schemas/product-listing.schema';
import { Order } from '../orderbook/order.schema';
import { OrderBrokerAssignedStatus } from '../orderbook/order-broker-assignment.enum';
import {
  getBrokerAssignmentResponseWindowMs,
  getBrokerAssignmentSweepIntervalMs,
} from '../orderbook/broker-assignment-expiry';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/schemas/notification.schema';
import {
  BrokerAssignedDealsQueryDto,
  BrokerDealHistoryQueryDto,
  BrokerOperationsOverviewQueryDto,
} from './broker-operations.dto';

const USER_SELECT = 'name fullName email phone companyName profilePicture';
type BrokerDealSide = 'buyer' | 'seller';
const AUTO_REJECT_NOTES =
  'Automatically rejected because the broker did not respond before the request expired.';

@Injectable()
export class BrokerOperationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BrokerOperationsService.name);
  private autoRejectSweepTimer: NodeJS.Timeout | null = null;
  private autoRejectSweepRunning = false;

  constructor(
    @InjectModel(DealRoom.name) private dealRoomModel: Model<DealRoom>,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(BrokerProfile.name)
    private brokerProfileModel: Model<BrokerProfile>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(ProductListing.name)
    private productListingModel: Model<ProductListing>,
    private readonly brokerService: BrokerService,
    private readonly dealRoomService: DealRoomService,
    private readonly notificationsService: NotificationsService,
  ) {}

  onModuleInit() {
    const enabled =
      String(process.env.BROKER_ASSIGNMENT_AUTO_REJECT_CRON_ENABLED ?? 'true')
        .trim()
        .toLowerCase() !== 'false';
    if (!enabled) {
      this.logger.log('Broker assignment auto-reject sweep is disabled');
      return;
    }

    const sweepMs = getBrokerAssignmentSweepIntervalMs();
    this.autoRejectSweepTimer = setInterval(() => {
      void this.runAutoRejectSweep();
    }, sweepMs);
    this.autoRejectSweepTimer.unref?.();
    this.logger.log(
      `Broker assignment auto-reject sweep started (${sweepMs}ms interval, window ${getBrokerAssignmentResponseWindowMs()}ms)`,
    );

    void this.runAutoRejectSweep();
  }

  onModuleDestroy() {
    if (this.autoRejectSweepTimer) {
      clearInterval(this.autoRejectSweepTimer);
      this.autoRejectSweepTimer = null;
    }
  }

  private async assertBroker(userId: string) {
    const license = await this.brokerService.findActiveBrokerLicense(userId);
    if (!license) {
      throw new ForbiddenException(
        'An active broker license is required for broker operations',
      );
    }
  }

  private brokerRoomFilter(brokerUserId: string) {
    const oid = new Types.ObjectId(brokerUserId);
    return {
      $or: [
        { buyerBrokerId: oid },
        { sellerBrokerId: oid },
        { invitedBuyerBrokerId: oid },
        { invitedSellerBrokerId: oid },
        { invitedCommonBrokerId: oid },
        { commonBrokerId: oid },
        {
          participants: {
            $elemMatch: {
              userId: oid,
              role: {
                $in: [
                  DealRoomParticipantRole.BUYER_BROKER,
                  DealRoomParticipantRole.SELLER_BROKER,
                  DealRoomParticipantRole.COMMON_BROKER,
                ],
              },
            },
          },
        },
      ],
    };
  }

  private brokerOrderFilter(
    brokerUserId: string,
    statuses: OrderBrokerAssignedStatus[] = [
      OrderBrokerAssignedStatus.ASSIGNED,
      OrderBrokerAssignedStatus.ACCEPTED,
    ],
  ) {
    return {
      brokerId: new Types.ObjectId(brokerUserId),
      brokerAssigned: { $in: statuses },
      status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
    };
  }

  private idString(value: unknown) {
    if (!value) return undefined;
    if (value instanceof Types.ObjectId) return value.toString();
    if (typeof value === 'string') return value;
    if (typeof value === 'object' && '_id' in value) {
      const id = (value as { _id?: unknown })._id;
      return id instanceof Types.ObjectId || typeof id === 'string'
        ? id.toString()
        : undefined;
    }
    return typeof (value as { toString?: unknown }).toString === 'function'
      ? (value as { toString: () => string }).toString()
      : undefined;
  }

  private getParticipant(room: DealRoom, brokerUserId: string) {
    const entries = (room.participants ?? []).filter(
      (p) => this.idString(p.userId) === brokerUserId,
    );
    if (entries.length <= 1) return entries[0];
    // The same broker can hold two roles (e.g. seller side accepted while the
    // buyer side is still invited). Surface the pending invite first.
    const priority = [
      DealRoomParticipantStatus.INVITED,
      DealRoomParticipantStatus.ACCEPTED,
      DealRoomParticipantStatus.REJECTED,
    ];
    for (const status of priority) {
      const match = entries.find((p) => p.status === status);
      if (match) return match;
    }
    return entries[0];
  }

  private getBrokerInviteStatus(room: DealRoom, brokerUserId: string) {
    const participant = this.getParticipant(room, brokerUserId);
    if (participant?.status) return participant.status;

    if (
      this.idString(room.invitedBuyerBrokerId) === brokerUserId ||
      this.idString(room.invitedSellerBrokerId) === brokerUserId ||
      this.idString(room.invitedCommonBrokerId) === brokerUserId
    ) {
      return DealRoomParticipantStatus.INVITED;
    }
    if (
      this.idString(room.buyerBrokerId) === brokerUserId ||
      this.idString(room.sellerBrokerId) === brokerUserId ||
      this.idString(room.commonBrokerId) === brokerUserId
    ) {
      return DealRoomParticipantStatus.ACCEPTED;
    }

    return undefined;
  }

  private getBrokerInviteAssignedAt(room: DealRoom, brokerUserId: string) {
    const role = this.getBrokerParticipantRole(room, brokerUserId);
    const history = (room.brokerAssignmentHistory || [])
      .filter(
        (item) =>
          this.idString(item.brokerId) === brokerUserId &&
          (!role || item.role === role),
      )
      .sort(
        (a, b) =>
          new Date(b.assignedAt ?? 0).getTime() -
          new Date(a.assignedAt ?? 0).getTime(),
      )[0];
    return (
      history?.assignedAt ??
      (room as DealRoom & { createdAt?: Date }).createdAt ??
      new Date()
    );
  }

  private async recordBrokerResponseSpeed(
    brokerUserId: string,
    assignedAt: Date | string | undefined,
    respondedAt: Date,
  ) {
    const assignedTime = assignedAt ? new Date(assignedAt).getTime() : NaN;
    const respondedTime = respondedAt.getTime();
    if (
      Number.isNaN(assignedTime) ||
      Number.isNaN(respondedTime) ||
      respondedTime < assignedTime
    ) {
      return;
    }

    const latestMinutes = Number(
      ((respondedTime - assignedTime) / (1000 * 60)).toFixed(2),
    );
    const profile = await this.brokerProfileModel.findOneAndUpdate(
      { userId: new Types.ObjectId(brokerUserId) },
      {
        $setOnInsert: {
          userId: new Types.ObjectId(brokerUserId),
          defaultCommissionRatePercent: 1,
          taggedCities: [],
          commoditySpecializations: [],
          references: [],
          languagesHandled: [],
          latestResponseSpeedMinutes: 0,
          averageResponseSpeedMinutes: 0,
          responseSpeedSampleCount: 0,
        },
      },
      { new: true, upsert: true },
    );

    if (!profile) return;

    const prevCount = profile.responseSpeedSampleCount ?? 0;
    const nextCount = prevCount + 1;
    const prevAverage = profile.averageResponseSpeedMinutes ?? 0;
    const nextAverage =
      prevCount === 0
        ? latestMinutes
        : Number(
            ((prevAverage * prevCount + latestMinutes) / nextCount).toFixed(2),
          );

    profile.latestResponseSpeedMinutes = latestMinutes;
    profile.averageResponseSpeedMinutes = nextAverage;
    profile.responseSpeedSampleCount = nextCount;
    await profile.save();
  }

  private inviteExpiryFromAssignedAt(assignedAt?: Date | string) {
    const assignedTime = assignedAt ? new Date(assignedAt).getTime() : 0;
    if (!assignedTime || Number.isNaN(assignedTime)) return undefined;
    return new Date(assignedTime + getBrokerAssignmentResponseWindowMs());
  }

  private brokerInviteExpiry(room: DealRoom, brokerUserId: string) {
    if (
      this.getBrokerInviteStatus(room, brokerUserId) !==
      DealRoomParticipantStatus.INVITED
    ) {
      return undefined;
    }
    return this.inviteExpiryFromAssignedAt(
      this.getBrokerInviteAssignedAt(room, brokerUserId),
    );
  }

  private orderInviteExpiry(order: Order) {
    if (order.brokerAssigned !== OrderBrokerAssignedStatus.ASSIGNED) {
      return undefined;
    }
    return this.inviteExpiryFromAssignedAt(
      order.brokerAssignedAt ??
        (order as Order & { createdAt?: Date }).createdAt,
    );
  }

  private secondsRemaining(expiresAt?: Date) {
    if (!expiresAt) return undefined;
    return Math.max(0, Math.ceil((expiresAt.getTime() - Date.now()) / 1000));
  }

  private async expireStaleAssignments(brokerUserId: string) {
    const cutoff = new Date(Date.now() - getBrokerAssignmentResponseWindowMs());
    const brokerObjectId = new Types.ObjectId(brokerUserId);

    const rooms = await this.dealRoomModel
      .find({
        $and: [
          {
            $or: [
              { invitedBuyerBrokerId: brokerObjectId },
              { invitedSellerBrokerId: brokerObjectId },
              { invitedCommonBrokerId: brokerObjectId },
              {
                participants: {
                  $elemMatch: {
                    userId: brokerObjectId,
                    status: DealRoomParticipantStatus.INVITED,
                  },
                },
              },
            ],
          },
          {
            $or: [
              {
                brokerAssignmentHistory: {
                  $elemMatch: {
                    brokerId: brokerObjectId,
                    status: DealRoomParticipantStatus.INVITED,
                    assignedAt: { $lte: cutoff },
                  },
                },
              },
              { createdAt: { $lte: cutoff } },
            ],
          },
        ],
      })
      .exec();

    for (const room of rooms) {
      if (
        this.getBrokerInviteStatus(room, brokerUserId) !==
        DealRoomParticipantStatus.INVITED
      ) {
        continue;
      }
      const expiresAt = this.brokerInviteExpiry(room, brokerUserId);
      if (!expiresAt || expiresAt.getTime() > Date.now()) continue;
      await this.dealRoomService.brokerRejectDeal(
        brokerUserId,
        room._id.toString(),
        AUTO_REJECT_NOTES,
      );
    }

    const orders = await this.orderModel
      .find({
        brokerId: brokerObjectId,
        brokerAssigned: OrderBrokerAssignedStatus.ASSIGNED,
        status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
        brokerAssignedAt: { $lte: cutoff },
      })
      .exec();

    for (const order of orders) {
      await this.respondToOrderAssignment(
        brokerUserId,
        order._id.toString(),
        OrderBrokerAssignedStatus.REJECTED,
        AUTO_REJECT_NOTES,
        { skipExpiryCheck: true, skipBrokerValidation: true },
      );
    }
  }

  private collectInvitedBrokerIds(room: DealRoom): string[] {
    const ids = new Set<string>();
    const candidates = [
      this.idString(room.invitedBuyerBrokerId),
      this.idString(room.invitedSellerBrokerId),
      this.idString(room.invitedCommonBrokerId),
    ].filter(Boolean) as string[];
    for (const id of candidates) ids.add(id);

    for (const participant of room.participants ?? []) {
      if (participant.status !== DealRoomParticipantStatus.INVITED) continue;
      if (
        ![
          DealRoomParticipantRole.BUYER_BROKER,
          DealRoomParticipantRole.SELLER_BROKER,
          DealRoomParticipantRole.COMMON_BROKER,
        ].includes(participant.role)
      ) {
        continue;
      }
      const participantId = this.idString(participant.userId);
      if (participantId) ids.add(participantId);
    }

    return [...ids];
  }

  private async runAutoRejectSweep() {
    if (this.autoRejectSweepRunning) return;
    this.autoRejectSweepRunning = true;
    try {
      const cutoff = new Date(
        Date.now() - getBrokerAssignmentResponseWindowMs(),
      );
      const [rooms, orders] = await Promise.all([
        this.dealRoomModel
          .find({
            status: {
              $in: [
                DealRoomStatus.OPEN,
                DealRoomStatus.IN_NEGOTIATION,
                DealRoomStatus.AGREEMENT_PENDING,
                DealRoomStatus.AGREED,
              ],
            },
            $and: [
              {
                $or: [
                  { invitedBuyerBrokerId: { $exists: true, $ne: null } },
                  { invitedSellerBrokerId: { $exists: true, $ne: null } },
                  { invitedCommonBrokerId: { $exists: true, $ne: null } },
                  {
                    participants: {
                      $elemMatch: {
                        status: DealRoomParticipantStatus.INVITED,
                        role: {
                          $in: [
                            DealRoomParticipantRole.BUYER_BROKER,
                            DealRoomParticipantRole.SELLER_BROKER,
                            DealRoomParticipantRole.COMMON_BROKER,
                          ],
                        },
                      },
                    },
                  },
                ],
              },
              {
                $or: [
                  {
                    brokerAssignmentHistory: {
                      $elemMatch: {
                        status: DealRoomParticipantStatus.INVITED,
                        assignedAt: { $lte: cutoff },
                      },
                    },
                  },
                  { createdAt: { $lte: cutoff } },
                ],
              },
            ],
          })
          .exec(),
        this.orderModel
          .find({
            brokerAssigned: OrderBrokerAssignedStatus.ASSIGNED,
            brokerId: { $exists: true, $ne: null },
            status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
            brokerAssignedAt: { $lte: cutoff },
          })
          .select('_id brokerId brokerAssignedAt createdAt')
          .exec(),
      ]);

      let dealRoomRejects = 0;
      let orderRejects = 0;

      for (const room of rooms) {
        for (const brokerUserId of this.collectInvitedBrokerIds(room)) {
          const expiresAt = this.brokerInviteExpiry(room, brokerUserId);
          if (!expiresAt || expiresAt.getTime() > Date.now()) continue;
          await this.dealRoomService.brokerRejectDeal(
            brokerUserId,
            room._id.toString(),
            AUTO_REJECT_NOTES,
          );
          dealRoomRejects += 1;
        }
      }

      for (const order of orders) {
        const brokerUserId = this.idString(order.brokerId);
        if (!brokerUserId) continue;
        await this.respondToOrderAssignment(
          brokerUserId,
          order._id.toString(),
          OrderBrokerAssignedStatus.REJECTED,
          AUTO_REJECT_NOTES,
          { skipExpiryCheck: true, skipBrokerValidation: true },
        );
        orderRejects += 1;
      }

      if (dealRoomRejects > 0 || orderRejects > 0) {
        this.logger.log(
          `Auto-reject sweep completed (dealRooms=${dealRoomRejects}, orders=${orderRejects})`,
        );
      }
    } catch (error) {
      this.logger.error(
        'Auto-reject sweep failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.autoRejectSweepRunning = false;
    }
  }

  private getBrokerParticipantRole(
    room: DealRoom,
    brokerUserId: string,
  ): DealRoomParticipantRole | undefined {
    const participant = this.getParticipant(room, brokerUserId);
    if (participant?.role) return participant.role;

    const side = this.dealRoomService.getBrokerSideForUser(room, brokerUserId);
    if (side === 'buyer_broker') return DealRoomParticipantRole.BUYER_BROKER;
    if (side === 'seller_broker') return DealRoomParticipantRole.SELLER_BROKER;
    if (side === 'common_broker') return DealRoomParticipantRole.COMMON_BROKER;

    return undefined;
  }

  private brokerSideLabel(
    room: DealRoom,
    brokerUserId: string,
    sideOverride?: BrokerDealSide | null,
  ) {
    if (!sideOverride && this.isEffectivelyCommonBroker(room, brokerUserId)) {
      return 'Common broker';
    }
    const brokerSide =
      sideOverride ?? this.getBrokerPartySide(room, brokerUserId);
    if (brokerSide === 'buyer') return 'Buyer-side';
    if (brokerSide === 'seller') return 'Seller-side';
    if (this.idString(room.commonBrokerId) === brokerUserId) {
      return 'Common broker';
    }
    const side = this.dealRoomService.getBrokerSideForUser(room, brokerUserId);
    if (side === 'buyer_broker') return 'Buyer-side';
    if (side === 'seller_broker') return 'Seller-side';
    if (side === 'common_broker') return 'Common broker';
    const role = this.getBrokerParticipantRole(room, brokerUserId);
    if (role === DealRoomParticipantRole.BUYER_BROKER) return 'Buyer-side';
    if (role === DealRoomParticipantRole.SELLER_BROKER) return 'Seller-side';
    if (role === DealRoomParticipantRole.COMMON_BROKER) return 'Common broker';
    return 'Broker';
  }

  private dealValue(room: DealRoom) {
    return (room.price ?? 0) * (room.quantity ?? 0);
  }

  private isBrokerAcceptedOnRoom(
    room: DealRoom,
    brokerUserId: string,
    sideOverride?: BrokerDealSide | null,
  ) {
    if (this.isCommonBrokerOnRoom(room, brokerUserId)) {
      return true;
    }
    if (sideOverride === 'buyer') {
      return this.idString(room.buyerBrokerId) === brokerUserId;
    }
    if (sideOverride === 'seller') {
      return this.idString(room.sellerBrokerId) === brokerUserId;
    }
    return this.getBrokerPartySides(room, brokerUserId).length > 0;
  }

  private isCommonBrokerOnRoom(room: DealRoom, brokerUserId: string) {
    return (
      this.idString(room.commonBrokerId) === brokerUserId ||
      this.idString(room.invitedCommonBrokerId) === brokerUserId
    );
  }

  /**
   * Common broker either via the dedicated common fields or because the same
   * broker sits on both the buyer and seller side (e.g. one side accepted
   * while the other is still invited).
   */
  private isEffectivelyCommonBroker(room: DealRoom, brokerUserId: string) {
    return (
      this.isCommonBrokerOnRoom(room, brokerUserId) ||
      this.getBrokerPartySides(room, brokerUserId).length === 2
    );
  }

  /** Sides the broker has accepted vs sides still awaiting their response. */
  private getBrokerSideStates(room: DealRoom, brokerUserId: string) {
    const acceptedSides: BrokerDealSide[] = [];
    const pendingSides: BrokerDealSide[] = [];
    if (this.idString(room.commonBrokerId) === brokerUserId) {
      acceptedSides.push('buyer', 'seller');
    } else if (this.idString(room.invitedCommonBrokerId) === brokerUserId) {
      pendingSides.push('buyer', 'seller');
    } else {
      if (this.idString(room.buyerBrokerId) === brokerUserId) {
        acceptedSides.push('buyer');
      } else if (this.idString(room.invitedBuyerBrokerId) === brokerUserId) {
        pendingSides.push('buyer');
      }
      if (this.idString(room.sellerBrokerId) === brokerUserId) {
        acceptedSides.push('seller');
      } else if (this.idString(room.invitedSellerBrokerId) === brokerUserId) {
        pendingSides.push('seller');
      }
    }
    return { acceptedSides, pendingSides };
  }

  private getBrokerPartySide(
    room: DealRoom,
    brokerUserId: string,
  ): BrokerDealSide | null {
    return this.getBrokerPartySides(room, brokerUserId)[0] ?? null;
  }

  private getBrokerPartySides(
    room: DealRoom,
    brokerUserId: string,
  ): BrokerDealSide[] {
    const sides: BrokerDealSide[] = [];
    if (this.isCommonBrokerOnRoom(room, brokerUserId)) {
      return [];
    }
    if (
      this.idString(room.buyerBrokerId) === brokerUserId ||
      this.idString(room.invitedBuyerBrokerId) === brokerUserId
    ) {
      sides.push('buyer');
    }
    if (
      this.idString(room.sellerBrokerId) === brokerUserId ||
      this.idString(room.invitedSellerBrokerId) === brokerUserId
    ) {
      sides.push('seller');
    }
    return sides;
  }

  private getBrokerCommissionSides(
    room: DealRoom,
    brokerUserId: string,
  ): BrokerDealSide[] {
    if (this.isCommonBrokerOnRoom(room, brokerUserId)) {
      return ['buyer', 'seller'];
    }

    return this.getBrokerPartySides(room, brokerUserId);
  }

  private resolveCommissionForBroker(
    room: DealRoom,
    brokerUserId: string,
    defaultRatePercent: number,
    sideOverride?: BrokerDealSide | null,
  ) {
    const participantStatus = this.getBrokerInviteStatus(room, brokerUserId);
    const side = sideOverride ?? this.getBrokerPartySide(room, brokerUserId);
    const brokerAccepted = this.isBrokerAcceptedOnRoom(
      room,
      brokerUserId,
      side,
    );
    const tradeValue = this.dealValue(room);

    let stored =
      side === 'buyer'
        ? room.buyerBrokerCommission
        : side === 'seller'
          ? room.sellerBrokerCommission
          : (room.buyerBrokerCommission ?? room.sellerBrokerCommission);

    const ratePercent = stored?.ratePercent ?? defaultRatePercent;
    const amount =
      stored?.amount ?? Math.round((tradeValue * ratePercent) / 100);

    if (!stored) {
      stored = {
        ratePercent,
        amount,
        currency: 'INR',
        paymentStatus: BrokerCommissionPaymentStatus.PENDING,
        trigger: BrokerCommissionTrigger.DEAL_ONGOING,
      };
    }

    const trigger = side
      ? resolveBrokerCommissionTrigger(
          participantStatus,
          brokerAccepted,
          isSideChecklistComplete(room, side),
          stored,
        )
      : BrokerCommissionTrigger.PENDING_ACCEPTANCE;

    return {
      ratePercent,
      amount,
      paymentStatus: brokerAccepted
        ? stored.paymentStatus
        : BrokerCommissionPaymentStatus.PENDING,
      trigger,
      brokerAccepted,
      sideCompletion: side
        ? getSideCompletion(room, side, participantStatus)
        : null,
    };
  }

  private resolveTotalCommissionForBroker(
    room: DealRoom,
    brokerUserId: string,
    defaultRatePercent: number,
  ) {
    const sides = this.getBrokerCommissionSides(room, brokerUserId);
    if (sides.length === 0) {
      return this.resolveCommissionForBroker(
        room,
        brokerUserId,
        defaultRatePercent,
        null,
      );
    }

    const rows = sides.map((side) =>
      this.resolveCommissionForBroker(
        room,
        brokerUserId,
        defaultRatePercent,
        side,
      ),
    );
    return {
      ratePercent: rows.reduce((sum, row) => sum + (row.ratePercent ?? 0), 0),
      amount: rows.reduce((sum, row) => sum + (row.amount ?? 0), 0),
      paymentStatus: rows.every(
        (row) => row.paymentStatus === BrokerCommissionPaymentStatus.PAID,
      )
        ? BrokerCommissionPaymentStatus.PAID
        : BrokerCommissionPaymentStatus.PENDING,
      trigger: rows.every(
        (row) => row.trigger === BrokerCommissionTrigger.DEAL_COMPLETED,
      )
        ? BrokerCommissionTrigger.DEAL_COMPLETED
        : BrokerCommissionTrigger.PENDING_ACCEPTANCE,
      brokerAccepted: rows.some((row) => row.brokerAccepted),
      sideCompletion: null,
    };
  }

  private mapDealCard(
    room: DealRoom,
    brokerUserId: string,
    defaultRatePercent = 1,
    sideOverride?: BrokerDealSide | null,
  ) {
    const brokerInviteStatus = this.getBrokerInviteStatus(room, brokerUserId);
    const brokerInviteExpiresAt = this.brokerInviteExpiry(room, brokerUserId);
    const tradeValue = this.dealValue(room);
    const commission = this.resolveCommissionForBroker(
      room,
      brokerUserId,
      defaultRatePercent,
      sideOverride,
    );
    const totalCommission = this.resolveTotalCommissionForBroker(
      room,
      brokerUserId,
      defaultRatePercent,
    );
    const product = room.productId as unknown as {
      name?: string;
      commodity?: { name?: string };
      images?: string[];
      packagingUnit?: { name?: string; defaultQuantity?: number } | null;
    };
    const listing = room.productListingId as unknown as {
      images?: string[];
    } | null;
    const packagingUnit = product?.packagingUnit;
    const productImages =
      (listing?.images && listing.images.length > 0
        ? listing.images
        : product?.images) ?? [];
    const buyer = room.buyerId as unknown as {
      fullName?: string;
      name?: string;
      companyName?: string;
      email?: string;
      phone?: string;
    };
    const seller = room.sellerId as unknown as {
      fullName?: string;
      name?: string;
      companyName?: string;
      email?: string;
      phone?: string;
    };
    const buyerBroker = (room.buyerBrokerId ??
      room.invitedBuyerBrokerId) as unknown as {
      fullName?: string;
      name?: string;
      companyName?: string;
      email?: string;
      phone?: string;
    };
    const sellerBroker = (room.sellerBrokerId ??
      room.invitedSellerBrokerId) as unknown as {
      fullName?: string;
      name?: string;
      companyName?: string;
      email?: string;
      phone?: string;
    };
    const isCommonBroker = this.isEffectivelyCommonBroker(room, brokerUserId);
    const currentSide =
      sideOverride ??
      (isCommonBroker ? null : this.getBrokerPartySide(room, brokerUserId));
    const { acceptedSides, pendingSides } = this.getBrokerSideStates(
      room,
      brokerUserId,
    );
    const peerBroker =
      currentSide === 'seller'
        ? buyerBroker
        : currentSide === 'buyer'
          ? sellerBroker
          : undefined;
    const peerBrokerLabel =
      currentSide === 'seller'
        ? 'Buyer Broker'
        : currentSide === 'buyer'
          ? 'Seller Broker'
          : undefined;

    let dealUiStatus = 'matched';
    if (brokerInviteStatus === DealRoomParticipantStatus.INVITED) {
      // Partial common broker: one side accepted, other side still pending.
      // Show as active (broker_coordination) rather than just matched so the
      // broker can access the deal room and perform their accepted-side work.
      if (
        acceptedSides.length > 0 &&
        [
          DealRoomStatus.OPEN,
          DealRoomStatus.IN_NEGOTIATION,
          DealRoomStatus.AGREEMENT_PENDING,
        ].includes(room.status)
      ) {
        dealUiStatus = 'broker_coordination';
      } else {
        dealUiStatus = 'matched';
      }
    } else if (brokerInviteStatus === DealRoomParticipantStatus.REJECTED) {
      dealUiStatus = 'broker_rejected';
    } else if (
      room.brokerCoordinationStatus ===
      BrokerCoordinationStatus.COORDINATION_COMPLETE
    ) {
      dealUiStatus = 'coordination_complete';
    } else if (
      brokerInviteStatus === DealRoomParticipantStatus.ACCEPTED &&
      [
        DealRoomStatus.OPEN,
        DealRoomStatus.IN_NEGOTIATION,
        DealRoomStatus.AGREEMENT_PENDING,
      ].includes(room.status)
    ) {
      dealUiStatus = 'broker_coordination';
    } else if (
      [DealRoomStatus.COMPLETED, DealRoomStatus.AGREED].includes(room.status)
    ) {
      dealUiStatus = 'completed';
    } else if (room.status === DealRoomStatus.CANCELLED) {
      dealUiStatus = 'cancelled';
    }

    return {
      cardKey: `${room._id.toString()}-${currentSide ?? 'common'}`,
      dealRoomId: room._id,
      productListingId: this.idString(room.productListingId) ?? null,
      isCommonBroker,
      acceptedSides,
      pendingSides,
      tradeId: room.tradeId,
      buyOrderId: room.buyOrderId,
      sellOrderId: room.sellOrderId,
      deliveryTrackingStatus: room.coordinationChecklist?.find(
        (item) => item.key === 'dispatch_coordinated',
      )?.status,
      dealCode: room.dealCode ?? `D-${room._id.toString().slice(-4)}`,
      commodity: resolveProductDisplayName(product as any, room.symbol) || '—',
      quantity: room.quantity,
      quantityLabel: this.formatQuantityLabel(room.quantity, packagingUnit),
      productImages,
      packagingName: packagingUnit?.name,
      packagingQtyPerUnit: packagingUnit?.defaultQuantity,
      pricePerUnit: room.price,
      brokerSide: this.brokerSideLabel(room, brokerUserId, currentSide),
      parties: `${seller?.companyName || seller?.fullName || seller?.name || 'Seller'} / ${buyer?.companyName || buyer?.fullName || buyer?.name || 'Buyer'}`,
      buyerName: buyer?.fullName || buyer?.name,
      sellerName: seller?.fullName || seller?.name,
      buyer: this.mapPartySummary(buyer),
      seller: this.mapPartySummary(seller),
      broker: this.mapPartySummary(peerBroker),
      brokerLabel: peerBrokerLabel,
      matchedPrice: room.price,
      matchedValue: tradeValue,
      matchedValueLabel: this.formatInr(tradeValue),
      totalCommissionAmount: totalCommission.amount,
      totalCommissionAmountLabel: this.formatInr(totalCommission.amount),
      symbol: room.symbol,
      status: room.status,
      brokerCoordinationStatus: room.brokerCoordinationStatus,
      brokerInviteStatus: brokerInviteStatus ?? 'invited',
      brokerInviteExpiresAt,
      brokerInviteSecondsRemaining: this.secondsRemaining(
        brokerInviteExpiresAt,
      ),
      dealUiStatus,
      commission: {
        ratePercent: commission.ratePercent,
        amount: commission.amount,
        amountLabel: this.formatInr(commission.amount),
        paymentStatus: commission.paymentStatus,
        trigger: commission.trigger,
      },
      sideCompletion: commission.sideCompletion,
      closedAt: room.closedAt,
      updatedAt: (room as DealRoom & { updatedAt?: Date }).updatedAt,
      createdAt: (room as DealRoom & { createdAt?: Date }).createdAt,
    };
  }

  private formatQuantityLabel(
    quantity: number | undefined,
    packagingUnit?: { name?: string; defaultQuantity?: number } | null,
    suffix?: string,
  ): string | undefined {
    if (!quantity) return undefined;
    const name = packagingUnit?.name;
    // Show "500 Bag" — the detail (1 Bag = 10kg) is shown in the info popup
    const label = name ? `${quantity} ${name}` : `${quantity} units`;
    return suffix ? `${label} ${suffix}` : label;
  }

  private formatInr(amount: number) {
    if (amount >= 100000) {
      return `₹${(amount / 100000).toFixed(1)}L`;
    }
    if (amount >= 1000) {
      return `₹${(amount / 1000).toFixed(1)}K`;
    }
    return `₹${amount}`;
  }

  private mapPartySummary(
    party?: {
      fullName?: string;
      name?: string;
      companyName?: string;
      email?: string;
      phone?: string;
    } | null,
  ) {
    if (!party) return null;
    if (
      !party.fullName &&
      !party.name &&
      !party.companyName &&
      !party.email &&
      !party.phone
    ) {
      return null;
    }
    return {
      name: party.fullName || party.name,
      companyName: party.companyName,
      email: party.email,
      phone: party.phone,
    };
  }

  private orderBrokerInviteStatus(order: Order) {
    if (order.brokerAssigned === OrderBrokerAssignedStatus.ASSIGNED) {
      return DealRoomParticipantStatus.INVITED;
    }
    if (order.brokerAssigned === OrderBrokerAssignedStatus.ACCEPTED) {
      return DealRoomParticipantStatus.ACCEPTED;
    }
    if (order.brokerAssigned === OrderBrokerAssignedStatus.REJECTED) {
      return DealRoomParticipantStatus.REJECTED;
    }
    return undefined;
  }

  private mapOrderAssignmentCard(order: Order, defaultRatePercent = 1) {
    const orderObj =
      typeof order.toObject === 'function' ? order.toObject() : order;
    const product = orderObj.productId as unknown as {
      name?: string;
      commodity?: { name?: string };
      images?: string[];
      packagingUnit?: { name?: string; defaultQuantity?: number } | null;
    };
    const orderListing = orderObj.productListingId as unknown as {
      images?: string[];
    } | null;
    const orderPackagingUnit = product?.packagingUnit;
    const orderProductImages =
      (orderListing?.images && orderListing.images.length > 0
        ? orderListing.images
        : product?.images) ?? [];
    const owner = orderObj.userId as unknown as {
      fullName?: string;
      name?: string;
      companyName?: string;
      email?: string;
      phone?: string;
    };
    // A partially matched order only has its remaining quantity left to
    // broker; matched portions are represented by their own deal rooms.
    const totalQuantity = orderObj.quantity ?? 0;
    const filledQuantity = orderObj.filledQuantity ?? 0;
    const remainingQuantity =
      orderObj.remainingQuantity ?? Math.max(totalQuantity - filledQuantity, 0);
    const effectiveQuantity =
      remainingQuantity > 0 ? remainingQuantity : totalQuantity;
    const orderValue = (orderObj.price ?? 0) * effectiveQuantity;
    const commissionAmount = Math.round(
      (orderValue * defaultRatePercent) / 100,
    );
    const brokerInviteStatus = this.orderBrokerInviteStatus(order);
    const brokerInviteExpiresAt = this.orderInviteExpiry(order);

    return {
      entityType: 'order',
      orderId: orderObj._id,
      dealRoomId: null,
      productListingId: this.idString(orderObj.productListingId) ?? null,
      tradeId: null,
      dealCode: `O-${orderObj._id.toString().slice(-4)}`,
      commodity:
        resolveProductDisplayName(product as any, orderObj.symbol) || '—',
      quantity: effectiveQuantity,
      quantityLabel: this.formatQuantityLabel(
        effectiveQuantity,
        orderPackagingUnit,
        filledQuantity > 0 ? '(remaining)' : undefined,
      ),
      productImages: orderProductImages,
      packagingName: orderPackagingUnit?.name,
      packagingQtyPerUnit: orderPackagingUnit?.defaultQuantity,
      pricePerUnit: orderObj.price,
      brokerSide: orderObj.side === 'BUY' ? 'Buyer-side' : 'Seller-side',
      parties: `${owner?.companyName || owner?.fullName || owner?.name || 'Order owner'} / Pending match`,
      buyerName:
        orderObj.side === 'BUY' ? owner?.fullName || owner?.name : undefined,
      sellerName:
        orderObj.side === 'SELL' ? owner?.fullName || owner?.name : undefined,
      buyer: orderObj.side === 'BUY' ? this.mapPartySummary(owner) : undefined,
      seller:
        orderObj.side === 'SELL' ? this.mapPartySummary(owner) : undefined,
      matchedPrice: undefined,
      matchedValue: orderValue,
      matchedValueLabel: this.formatInr(orderValue),
      symbol: orderObj.symbol,
      status: orderObj.status,
      orderStatus: orderObj.status,
      brokerCoordinationStatus: null,
      brokerInviteStatus: brokerInviteStatus ?? 'invited',
      brokerInviteExpiresAt,
      brokerInviteSecondsRemaining: this.secondsRemaining(
        brokerInviteExpiresAt,
      ),
      dealUiStatus:
        brokerInviteStatus === DealRoomParticipantStatus.REJECTED
          ? 'broker_rejected'
          : 'order_pending_match',
      commission: {
        ratePercent: defaultRatePercent,
        amount: commissionAmount,
        amountLabel: this.formatInr(commissionAmount),
        paymentStatus: BrokerCommissionPaymentStatus.PENDING,
        trigger: BrokerCommissionTrigger.PENDING_ACCEPTANCE,
      },
      sideCompletion: null,
      closedAt: undefined,
      updatedAt: (orderObj as { updatedAt?: Date }).updatedAt,
      createdAt: (orderObj as { createdAt?: Date }).createdAt,
    };
  }

  private startOfPeriod(period: 'today' | 'week') {
    const d = new Date();
    if (period === 'today') {
      d.setHours(0, 0, 0, 0);
      return d;
    }
    d.setDate(d.getDate() - 7);
    return d;
  }

  async getOverview(
    brokerUserId: string,
    query: BrokerOperationsOverviewQueryDto,
  ) {
    await this.assertBroker(brokerUserId);
    await this.expireStaleAssignments(brokerUserId);
    const base = this.brokerRoomFilter(brokerUserId);
    const periodStart = this.startOfPeriod(query.period ?? 'today');

    const rooms = await this.dealRoomModel.find(base).lean().exec();

    const profile = await this.brokerProfileModel
      .findOne({ userId: new Types.ObjectId(brokerUserId) })
      .lean()
      .exec();
    const defaultRate = profile?.defaultCommissionRatePercent ?? 1;

    let activeDeals = 0;
    let newMatchedDeals = 0;
    let completedDeals = 0;
    let pendingCommissionTotal = 0;

    for (const room of rooms) {
      const brokerInviteStatus = this.getBrokerInviteStatus(
        room as unknown as DealRoom,
        brokerUserId,
      );
      if (brokerInviteStatus === DealRoomParticipantStatus.REJECTED) continue;

      const commissionSides = this.getBrokerCommissionSides(
        room as unknown as DealRoom,
        brokerUserId,
      );
      const rows = (commissionSides.length > 0 ? commissionSides : [null]).map(
        (side) =>
          this.resolveCommissionForBroker(
            room as unknown as DealRoom,
            brokerUserId,
            defaultRate,
            side,
          ),
      );

      for (const row of rows) {
        if (
          row.brokerAccepted &&
          [
            BrokerCommissionTrigger.DEAL_ONGOING,
            BrokerCommissionTrigger.MANUAL_APPROVAL,
            BrokerCommissionTrigger.PENDING_ACCEPTANCE,
          ].includes(row.trigger) &&
          [
            BrokerCommissionPaymentStatus.PENDING,
            BrokerCommissionPaymentStatus.MANUAL_APPROVAL,
          ].includes(row.paymentStatus)
        ) {
          pendingCommissionTotal += row.amount ?? 0;
        }
      }

      const { acceptedSides: roomAcceptedSides } = this.getBrokerSideStates(
        room as unknown as DealRoom,
        brokerUserId,
      );
      const isPartiallyAccepted = roomAcceptedSides.length > 0;

      if (
        [DealRoomStatus.COMPLETED, DealRoomStatus.AGREED].includes(room.status)
      ) {
        completedDeals += 1;
      } else if (
        (brokerInviteStatus === DealRoomParticipantStatus.ACCEPTED ||
          isPartiallyAccepted) &&
        ![DealRoomStatus.CANCELLED].includes(room.status)
      ) {
        activeDeals += 1;
      }

      const createdAt = (room as { createdAt?: Date }).createdAt;
      if (
        brokerInviteStatus === DealRoomParticipantStatus.INVITED &&
        !isPartiallyAccepted &&
        createdAt &&
        createdAt >= periodStart
      ) {
        newMatchedDeals += 1;
      }
    }

    const orderAssignments = await this.orderModel
      .find(this.brokerOrderFilter(brokerUserId))
      .select('brokerAssigned createdAt status')
      .lean()
      .exec();

    for (const order of orderAssignments) {
      if (order.brokerAssigned === OrderBrokerAssignedStatus.ACCEPTED) {
        activeDeals += 1;
      }
      const createdAt = (order as { createdAt?: Date }).createdAt;
      if (
        order.brokerAssigned === OrderBrokerAssignedStatus.ASSIGNED &&
        createdAt &&
        createdAt >= periodStart
      ) {
        newMatchedDeals += 1;
      }
    }

    const user = await this.userModel
      .findById(brokerUserId)
      .select(USER_SELECT)
      .lean()
      .exec();

    const cities = profile?.taggedCities ?? [];
    const commodities = profile?.commoditySpecializations ?? [];
    const locationSpecialization =
      cities.length || commodities.length
        ? `${cities[0] ?? ''}${cities[0] && commodities.length ? ' - ' : ''}${commodities.slice(0, 3).join(', ')}`
        : undefined;

    return {
      success: true,
      profile: {
        name: user?.fullName || user?.name,
        locationSpecialization,
        isAvailable: profile?.isAvailable ?? true,
        isVerified: true,
        defaultCommissionRatePercent:
          profile?.defaultCommissionRatePercent ?? 1,
        languagesHandled: profile?.languagesHandled ?? [],
        averageResponseSpeedMinutes: profile?.averageResponseSpeedMinutes ?? 0,
      },
      stats: {
        activeDeals,
        completedDeals,
        pendingCommission: pendingCommissionTotal,
        newMatchedDeals,
      },
    };
  }

  async getAssignedDeals(
    brokerUserId: string,
    query: BrokerAssignedDealsQueryDto,
  ) {
    await this.assertBroker(brokerUserId);
    await this.expireStaleAssignments(brokerUserId);
    const filter: Record<string, unknown> = {
      ...this.brokerRoomFilter(brokerUserId),
    };

    if (query.status) filter.status = query.status;

    const activeStatuses = [
      DealRoomStatus.OPEN,
      DealRoomStatus.IN_NEGOTIATION,
      DealRoomStatus.AGREEMENT_PENDING,
      DealRoomStatus.AGREED,
    ];

    if (query.filter === 'active') {
      filter.status = { $in: activeStatuses };
    } else if (query.filter === 'today') {
      const start = this.startOfPeriod('today');
      filter.createdAt = { $gte: start };
    } else if (query.filter === 'week') {
      const start = this.startOfPeriod('week');
      filter.createdAt = { $gte: start };
    }

    const rooms = await this.dealRoomModel
      .find(filter)
      .populate('tradeId', 'symbol price quantity buyOrderId sellOrderId')
      .populate('buyOrderId', 'retained dispatched status side symbol skuId')
      .populate('sellOrderId', 'retained dispatched status side symbol skuId')
      .populate('buyerId', USER_SELECT)
      .populate('sellerId', USER_SELECT)
      .populate('buyerBrokerId', USER_SELECT)
      .populate('sellerBrokerId', USER_SELECT)
      .populate('invitedBuyerBrokerId', USER_SELECT)
      .populate('invitedSellerBrokerId', USER_SELECT)
      .populate({
        path: 'productId',
        select: 'name category images packagingUnit commodity',
        populate: [
          {
            path: 'packagingUnit',
            select: 'name defaultQuantity type value',
          },
          { path: 'commodity', select: 'name' },
        ],
      })
      .populate('productListingId', 'images')
      .sort({ updatedAt: -1 })
      .lean()
      .exec();

    const profile = await this.brokerProfileModel
      .findOne({ userId: new Types.ObjectId(brokerUserId) })
      .select('defaultCommissionRatePercent')
      .lean()
      .exec();
    const defaultRate = profile?.defaultCommissionRatePercent ?? 1;

    let data: any[] = rooms.map((r) =>
      this.mapDealCard(r as unknown as DealRoom, brokerUserId, defaultRate),
    );

    const orderStatuses =
      query.filter === 'pending_acceptance'
        ? [OrderBrokerAssignedStatus.ASSIGNED]
        : query.filter === 'active'
          ? [OrderBrokerAssignedStatus.ACCEPTED]
          : [
              OrderBrokerAssignedStatus.ASSIGNED,
              OrderBrokerAssignedStatus.ACCEPTED,
            ];
    const orderFilter: Record<string, unknown> = this.brokerOrderFilter(
      brokerUserId,
      orderStatuses,
    );
    if (query.filter === 'today') {
      const start = this.startOfPeriod('today');
      orderFilter.createdAt = { $gte: start };
    } else if (query.filter === 'week') {
      const start = this.startOfPeriod('week');
      orderFilter.createdAt = { $gte: start };
    }
    const orderAssignments = await this.orderModel
      .find(orderFilter)
      .populate('userId', USER_SELECT)
      .populate({
        path: 'productId',
        select: 'name category images packagingUnit commodity',
        populate: [
          {
            path: 'packagingUnit',
            select: 'name defaultQuantity type value',
          },
          { path: 'commodity', select: 'name' },
        ],
      })
      .populate('productListingId', 'images')
      .sort({ updatedAt: -1 })
      .lean()
      .exec();

    // Order assignment cards stay visible alongside their matched deal rooms:
    // a partially filled order still carries a mandate for its remaining
    // quantity, while each matched portion gets its own deal-room card.
    const orderCards =
      query.filter === 'matched'
        ? []
        : orderAssignments.map((order) =>
            this.mapOrderAssignmentCard(order as unknown as Order, defaultRate),
          );

    if (query.filter === 'pending_acceptance') {
      data = data.filter(
        (d) => d.brokerInviteStatus === DealRoomParticipantStatus.INVITED,
      );
    } else if (query.filter === 'matched') {
      data = data.filter((d) => d.dealUiStatus === 'matched');
    } else if (query.filter === 'active') {
      data = data.filter(
        (d) =>
          (d.brokerInviteStatus === DealRoomParticipantStatus.ACCEPTED ||
            (Array.isArray(d.acceptedSides) &&
              (d.acceptedSides as string[]).length > 0)) &&
          activeStatuses.includes(d.status as DealRoomStatus),
      );
    }

    data = [...data, ...orderCards].sort((a, b) => {
      const aTime = new Date(a.updatedAt ?? a.createdAt ?? 0).getTime();
      const bTime = new Date(b.updatedAt ?? b.createdAt ?? 0).getTime();
      return bTime - aTime;
    });

    return { success: true, data };
  }

  async getDealHistory(brokerUserId: string, query: BrokerDealHistoryQueryDto) {
    await this.assertBroker(brokerUserId);
    await this.expireStaleAssignments(brokerUserId);
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(Math.max(1, query.limit ?? 20), 100);
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = {
      ...this.brokerRoomFilter(brokerUserId),
    };

    if (query.filter === 'completed') {
      filter.status = {
        $in: [DealRoomStatus.COMPLETED, DealRoomStatus.AGREED],
      };
    } else if (query.filter === 'cancelled') {
      filter.status = DealRoomStatus.CANCELLED;
    } else if (query.filter === 'reverted') {
      filter.status = DealRoomStatus.DISPUTED;
    }

    const rooms = await this.dealRoomModel
      .find(filter)
      .populate('tradeId', 'symbol price quantity buyOrderId sellOrderId')
      .populate('buyOrderId', 'retained dispatched status side symbol skuId')
      .populate('sellOrderId', 'retained dispatched status side symbol skuId')
      .populate('buyerId', USER_SELECT)
      .populate('sellerId', USER_SELECT)
      .populate('buyerBrokerId', USER_SELECT)
      .populate('sellerBrokerId', USER_SELECT)
      .populate('invitedBuyerBrokerId', USER_SELECT)
      .populate('invitedSellerBrokerId', USER_SELECT)
      .populate({
        path: 'productId',
        select: 'name category images packagingUnit commodity',
        populate: [
          {
            path: 'packagingUnit',
            select: 'name defaultQuantity type value',
          },
          { path: 'commodity', select: 'name' },
        ],
      })
      .populate('productListingId', 'images')
      .sort({ closedAt: -1, updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec();

    const profile = await this.brokerProfileModel
      .findOne({ userId: new Types.ObjectId(brokerUserId) })
      .select('defaultCommissionRatePercent')
      .lean()
      .exec();
    const defaultRate = profile?.defaultCommissionRatePercent ?? 1;

    let data = rooms.map((r) => {
      const card = this.mapDealCard(
        r as unknown as DealRoom,
        brokerUserId,
        defaultRate,
      );
      return {
        ...card,
        closedDate: r.closedAt ?? (r as { updatedAt?: Date }).updatedAt,
        dealStatusLabel:
          r.status === DealRoomStatus.CANCELLED
            ? 'Cancelled'
            : r.status === DealRoomStatus.DISPUTED
              ? 'Reverted'
              : 'Completed',
      };
    });

    if (query.filter === 'commission_paid') {
      data = data.filter(
        (d) =>
          d.commission?.paymentStatus === BrokerCommissionPaymentStatus.PAID,
      );
    } else if (query.filter === 'commission_pending') {
      data = data.filter(
        (d) =>
          d.commission?.paymentStatus === BrokerCommissionPaymentStatus.PENDING,
      );
    } else if (query.filter === 'commission_manual_approval') {
      data = data.filter(
        (d) =>
          d.commission?.paymentStatus ===
          BrokerCommissionPaymentStatus.MANUAL_APPROVAL,
      );
    }

    const total = await this.dealRoomModel.countDocuments(filter);

    return {
      success: true,
      data,
      pagination: {
        currentPage: page,
        totalPages: Math.ceil(total / limit),
        total,
        hasNext: page * limit < total,
        hasPrev: page > 1,
      },
    };
  }

  async getCommissionDashboard(brokerUserId: string) {
    await this.assertBroker(brokerUserId);
    await this.expireStaleAssignments(brokerUserId);
    const rooms = await this.dealRoomModel
      .find(this.brokerRoomFilter(brokerUserId))
      .populate('tradeId', 'symbol price quantity buyOrderId sellOrderId')
      .populate({
        path: 'productId',
        select: 'name commodity',
        populate: { path: 'commodity', select: 'name' },
      })
      .sort({ updatedAt: -1 })
      .lean()
      .exec();

    let totalEarned = 0;
    let pendingCommission = 0;
    let paidCommission = 0;
    let acceptancePendingCommission = 0;
    const profile = await this.brokerProfileModel
      .findOne({ userId: new Types.ObjectId(brokerUserId) })
      .select('defaultCommissionRatePercent')
      .lean()
      .exec();
    const rate = profile?.defaultCommissionRatePercent ?? 1;

    const deals = rooms.flatMap((room) => {
      const sides = this.getBrokerCommissionSides(
        room as unknown as DealRoom,
        brokerUserId,
      );
      const cardSides: Array<BrokerDealSide | null> =
        sides.length > 0 ? sides : [null];
      return cardSides.map((side) => {
        const sideRow = this.resolveCommissionForBroker(
          room as unknown as DealRoom,
          brokerUserId,
          rate,
          side,
        );
        const amount = sideRow.amount;
        const tradeValue = this.dealValue(room as unknown as DealRoom);

        if (
          sideRow.brokerAccepted &&
          sideRow.trigger === BrokerCommissionTrigger.DEAL_COMPLETED &&
          sideRow.paymentStatus === BrokerCommissionPaymentStatus.PAID
        ) {
          paidCommission += amount;
          totalEarned += amount;
        } else if (!sideRow.brokerAccepted) {
          acceptancePendingCommission += amount;
        } else if (
          sideRow.brokerAccepted &&
          (sideRow.trigger === BrokerCommissionTrigger.DEAL_ONGOING ||
            sideRow.trigger === BrokerCommissionTrigger.MANUAL_APPROVAL ||
            sideRow.trigger === BrokerCommissionTrigger.PENDING_ACCEPTANCE)
        ) {
          if (
            sideRow.paymentStatus === BrokerCommissionPaymentStatus.PENDING ||
            sideRow.paymentStatus ===
              BrokerCommissionPaymentStatus.MANUAL_APPROVAL
          ) {
            pendingCommission += amount;
          }
        }

        const product = room.productId as unknown as {
          name?: string;
          commodity?: { name?: string };
        };
        return {
          dealRoomId: room._id,
          tradeId: room.tradeId,
          dealCode: room.dealCode,
          commodity:
            resolveProductDisplayName(product, room.symbol) || room.symbol,
          matchedValue: tradeValue,
          matchedValueLabel: this.formatInr(tradeValue),
          commissionAmount: amount,
          commissionAmountLabel: this.formatInr(amount),
          ratePercent: sideRow.ratePercent,
          paymentStatus: sideRow.paymentStatus,
          trigger: sideRow.trigger,
          brokerSide: this.brokerSideLabel(
            room as unknown as DealRoom,
            brokerUserId,
            side,
          ),
          brokerInviteStatus: this.getBrokerInviteStatus(
            room as unknown as DealRoom,
            brokerUserId,
          ),
          sideCompletion: sideRow.sideCompletion,
          checklistComplete: sideRow.sideCompletion?.checklistComplete ?? false,
        };
      });
    });

    return {
      success: true,
      summary: {
        totalEarned,
        totalEarnedLabel: this.formatInr(totalEarned),
        pendingCommission,
        pendingCommissionLabel: this.formatInr(pendingCommission),
        paidCommission,
        paidCommissionLabel: this.formatInr(paidCommission),
        acceptancePendingCommission,
        acceptancePendingCommissionLabel: this.formatInr(
          acceptancePendingCommission,
        ),
        commissionRatePercent: rate,
      },
      deals,
    };
  }

  async getAlerts(brokerUserId: string) {
    await this.assertBroker(brokerUserId);
    await this.expireStaleAssignments(brokerUserId);
    const rooms = await this.dealRoomModel
      .find({
        ...this.brokerRoomFilter(brokerUserId),
        status: {
          $in: [
            DealRoomStatus.OPEN,
            DealRoomStatus.IN_NEGOTIATION,
            DealRoomStatus.DISPUTED,
          ],
        },
      })
      .sort({ updatedAt: -1 })
      .limit(20)
      .lean()
      .exec();

    const alerts: Array<{
      type: string;
      dealCode: string;
      dealRoomId: string;
      message: string;
      severity: 'info' | 'warning' | 'critical';
    }> = [];

    for (const room of rooms) {
      const code = room.dealCode ?? room._id.toString();
      const brokerInviteStatus = this.getBrokerInviteStatus(
        room as unknown as DealRoom,
        brokerUserId,
      );

      if (brokerInviteStatus === DealRoomParticipantStatus.INVITED) {
        alerts.push({
          type: 'pending_acceptance',
          dealCode: code,
          dealRoomId: room._id.toString(),
          message: `${code} is awaiting your accept or reject decision.`,
          severity: 'warning',
        });
      }

      const row = this.resolveCommissionForBroker(
        room as unknown as DealRoom,
        brokerUserId,
        1,
      );
      if (
        row.brokerAccepted &&
        row.trigger === BrokerCommissionTrigger.DEAL_ONGOING &&
        row.paymentStatus === BrokerCommissionPaymentStatus.PENDING &&
        row.sideCompletion?.checklistComplete &&
        [DealRoomStatus.COMPLETED, DealRoomStatus.AGREED].includes(room.status)
      ) {
        alerts.push({
          type: 'commission_pending',
          dealCode: code,
          dealRoomId: room._id.toString(),
          message: `${code} commission is pending payment confirmation from the party.`,
          severity: 'info',
        });
      }

      if (room.status === DealRoomStatus.DISPUTED) {
        alerts.push({
          type: 'cancellation_review',
          dealCode: code,
          dealRoomId: room._id.toString(),
          message: `${code} requires coordination — deal is in dispute.`,
          severity: 'critical',
        });
      }

      const dispatchItem = room.coordinationChecklist?.find(
        (i) => i.key === 'dispatch_coordinated' && i.status === 'pending',
      );
      if (
        dispatchItem &&
        brokerInviteStatus === DealRoomParticipantStatus.ACCEPTED
      ) {
        alerts.push({
          type: 'dispatch_pending',
          dealCode: code,
          dealRoomId: room._id.toString(),
          message: `${code} needs dispatch coordination.`,
          severity: 'warning',
        });
      }
    }

    const pendingOrders = await this.orderModel
      .find(
        this.brokerOrderFilter(brokerUserId, [
          OrderBrokerAssignedStatus.ASSIGNED,
        ]),
      )
      .select('_id symbol side')
      .sort({ updatedAt: -1 })
      .limit(10)
      .lean()
      .exec();
    for (const order of pendingOrders) {
      const code = `O-${order._id.toString().slice(-4)}`;
      alerts.push({
        type: 'pending_acceptance',
        dealCode: code,
        dealRoomId: '',
        message: `${code} ${order.side === 'BUY' ? 'buyer-side' : 'seller-side'} order assignment is awaiting your accept or reject decision.`,
        severity: 'warning',
      });
    }

    return { success: true, data: alerts.slice(0, 10) };
  }

  async respondToOrderAssignment(
    brokerUserId: string,
    orderId: string,
    status:
      | OrderBrokerAssignedStatus.ACCEPTED
      | OrderBrokerAssignedStatus.REJECTED,
    notes?: string,
    options?: { skipExpiryCheck?: boolean; skipBrokerValidation?: boolean },
  ) {
    if (!options?.skipBrokerValidation) {
      await this.assertBroker(brokerUserId);
    }
    if (!Types.ObjectId.isValid(orderId)) {
      throw new BadRequestException('Invalid order id');
    }

    const order = await this.orderModel.findById(orderId).exec();
    if (!order) throw new NotFoundException('Order not found');
    if (order.brokerId?.toString() !== brokerUserId) {
      throw new ForbiddenException('You are not assigned to this order');
    }
    if (order.brokerAssigned !== OrderBrokerAssignedStatus.ASSIGNED) {
      throw new BadRequestException(
        'This order broker assignment has already been accepted or rejected',
      );
    }
    const expiresAt = this.orderInviteExpiry(order);
    if (
      !options?.skipExpiryCheck &&
      expiresAt &&
      expiresAt.getTime() <= Date.now()
    ) {
      return this.respondToOrderAssignment(
        brokerUserId,
        orderId,
        OrderBrokerAssignedStatus.REJECTED,
        AUTO_REJECT_NOTES,
        { skipExpiryCheck: true, skipBrokerValidation: true },
      );
    }

    const orderOwnerId = order.userId.toString();
    const orderOwnerModel = order.userModel === 'Admin' ? 'Admin' : 'User';
    const respondedAt = new Date();
    order.brokerAssigned = status;
    order.brokerRespondedAt = respondedAt;
    order.brokerResponseNotes = notes;
    order.brokerAssignmentHistory ??= [];
    order.brokerAssignmentHistory.push({
      brokerId: new Types.ObjectId(brokerUserId),
      status,
      respondedAt,
      notes,
      assignedAt: order.brokerAssignedAt ?? respondedAt,
    });
    await order.save();

    const dealRoomSync =
      await this.dealRoomService.syncDealRoomBrokersFromOrder(orderId);

    const populated = await order.populate([
      { path: 'userId', select: USER_SELECT },
      { path: 'productId', select: 'name category commodity', populate: { path: 'commodity', select: 'name' } },
    ]);
    const broker = await this.userModel
      .findById(brokerUserId)
      .select('fullName name companyName')
      .lean()
      .exec();
    const brokerName =
      broker?.companyName || broker?.fullName || broker?.name || 'Broker';
    const accepted = status === OrderBrokerAssignedStatus.ACCEPTED;
    const expired = !accepted && notes === AUTO_REJECT_NOTES;
    const notificationTitle = accepted
      ? 'Broker accepted'
      : expired
        ? 'Broker invite expired'
        : 'Broker rejected';
    const notificationEvent = accepted
      ? 'broker_order_accepted'
      : expired
        ? 'broker_order_expired'
        : 'broker_order_rejected';
    const notificationMessage = expired
      ? `${brokerName}'s broker assignment for order O-${order._id.toString().slice(-4)} expired before they responded.`
      : `${brokerName} ${accepted ? 'accepted' : 'rejected'} your broker assignment for order O-${order._id.toString().slice(-4)}.`;
    await this.notificationsService.publishSafe({
      recipientId: orderOwnerId,
      recipientModel: orderOwnerModel,
      title: notificationTitle,
      message: notificationMessage,
      type: accepted ? NotificationType.SUCCESS : NotificationType.WARNING,
      channels: ['in_app', 'push'],
      metadata: {
        event: notificationEvent,
        orderId: order._id.toString(),
        brokerId: brokerUserId,
        brokerName,
        brokerInviteStatus: status,
        autoRejected: expired,
        side: order.side,
        productName:
          resolveProductDisplayName(
            populated.productId as unknown as {
              name?: string;
              commodity?: { name?: string };
            },
            order.symbol,
          ) || order.symbol,
        notes,
      },
      push: {
        title: notificationTitle,
        body: expired
          ? `${brokerName}'s broker assignment expired before they responded.`
          : `${brokerName} ${accepted ? 'accepted' : 'rejected'} your broker assignment.`,
        data: {
          event: notificationEvent,
          orderId: order._id.toString(),
        },
      },
    });
    const profile = await this.brokerProfileModel
      .findOne({ userId: new Types.ObjectId(brokerUserId) })
      .select('defaultCommissionRatePercent')
      .lean()
      .exec();
    const defaultRate = profile?.defaultCommissionRatePercent ?? 1;

    if (status === OrderBrokerAssignedStatus.ACCEPTED) {
      await this.recordBrokerResponseSpeed(
        brokerUserId,
        order.brokerAssignedAt ??
          (order as Order & { createdAt?: Date }).createdAt,
        respondedAt,
      );
    }

    return {
      success: true,
      message:
        status === OrderBrokerAssignedStatus.ACCEPTED
          ? 'Order broker assignment accepted'
          : 'Order broker assignment rejected',
      data: this.mapOrderAssignmentCard(populated, defaultRate),
      dealRoomSync,
    };
  }

  async acceptOrderAssignment(
    brokerUserId: string,
    orderId: string,
    notes?: string,
  ) {
    console.log({ orderId, brokerUserId, notes });
    return this.respondToOrderAssignment(
      brokerUserId,
      orderId,
      OrderBrokerAssignedStatus.ACCEPTED,
      notes,
    );
  }

  async rejectOrderAssignment(
    brokerUserId: string,
    orderId: string,
    notes?: string,
  ) {
    return this.respondToOrderAssignment(
      brokerUserId,
      orderId,
      OrderBrokerAssignedStatus.REJECTED,
      notes,
    );
  }

  async acceptDealAssignment(
    brokerUserId: string,
    dealRoomId: string,
    notes?: string,
    side?: 'buyer' | 'seller' | 'both',
  ) {
    await this.assertBroker(brokerUserId);
    const room = await this.dealRoomModel.findById(dealRoomId).exec();
    if (!room) throw new NotFoundException('Deal room not found');
    if (
      this.getBrokerInviteStatus(room, brokerUserId) !==
      DealRoomParticipantStatus.INVITED
    ) {
      return this.dealRoomService.brokerAcceptDeal(
        brokerUserId,
        dealRoomId,
        notes,
        side,
      );
    }

    const expiresAt = this.brokerInviteExpiry(room, brokerUserId);
    if (expiresAt && expiresAt.getTime() <= Date.now()) {
      return this.dealRoomService.brokerRejectDeal(
        brokerUserId,
        dealRoomId,
        AUTO_REJECT_NOTES,
      );
    }

    const result = await this.dealRoomService.brokerAcceptDeal(
      brokerUserId,
      dealRoomId,
      notes,
      side,
    );
    const respondedAt = new Date();
    await this.recordBrokerResponseSpeed(
      brokerUserId,
      this.getBrokerInviteAssignedAt(room, brokerUserId),
      respondedAt,
    );
    return result;
  }

  async rejectDealAssignment(
    brokerUserId: string,
    dealRoomId: string,
    notes?: string,
  ) {
    await this.assertBroker(brokerUserId);
    return this.dealRoomService.brokerRejectDeal(
      brokerUserId,
      dealRoomId,
      notes,
    );
  }

  async getDealRoomDetail(brokerUserId: string, dealRoomId: string) {
    await this.assertBroker(brokerUserId);
    await this.expireStaleAssignments(brokerUserId);
    const room = await this.dealRoomModel.findById(dealRoomId).exec();
    if (!room) throw new NotFoundException('Deal room not found');

    const brokerRole = this.getBrokerParticipantRole(room, brokerUserId);
    if (!brokerRole) {
      throw new ForbiddenException('You are not assigned to this deal');
    }

    return this.dealRoomService.findOne(dealRoomId, brokerUserId);
  }
}

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  License,
  LicenseStatus,
  LicenseType,
} from '../licenses/license.schema';
import { Order } from '../orderbook/order.schema';
import { getBrokerAssignmentResponseWindowMs } from '../orderbook/broker-assignment-expiry';
import { OrderBrokerAssignedStatus } from '../orderbook/order-broker-assignment.enum';
import { Trade } from '../orderbook/trade.schema';
import {
  AssignDealRoomBrokersDto,
  CreateDealRoomDto,
  DealRoomCommissionDto,
  DealRoomQueryDto,
  AddDealRoomDocumentDto,
  AddDealRoomMessageDto,
  RespondToDealRoomInviteDto,
  SyncExistingCoordinationChecklistsDto,
  UpdateBrokerCommissionPaymentDto,
  UpdateCoordinationChecklistDto,
  UpdateDealRoomStatusDto,
} from './dto/deal-room.dto';
import {
  BrokerAssignmentMode,
  BrokerCommissionPaymentStatus,
  BrokerCoordinationStatus,
  BrokerSideCommission,
  CoordinationChecklistStatus,
  DealRoomBrokerSide,
  CoordinationAssigneeRole,
  DealRoom,
  DealRoomParticipantRole,
  DealRoomParticipantStatus,
  DealRoomMessageType,
  DealRoomStatus,
} from './schemas/deal-room.schema';
import { BrokerProfile } from '../broker/broker-profile.schema';
import { User } from '../users/user.schema';
import { Product } from '../products/schemas/product.schema';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/schemas/notification.schema';
import {
  buildCoordinationChecklist,
  buildDealCode,
  mergeChecklistPreservingProgress,
} from './deal-room-checklist.defaults';
import {
  applyBrokerCommissionPaymentForCheckpoint,
  applyCommissionTriggerForSide,
  brokerPartySide,
  canParticipantUpdateChecklistItem,
  getChecklistItemSide,
  getSideCompletion,
  isSideChecklistComplete,
  resolveChecklistAssigneeLabel,
  resolveChecklistDisplayLabel,
  syncAllCommissionTriggers,
  syncBrokerCommissionPaymentFromCheckpoints,
  syncGlobalDealCompletedChecklist,
} from './deal-room-coordination.helper';
import { BrokerCommissionTrigger } from './schemas/deal-room.schema';

type LeanTradeContext = {
  trade?: Trade | null;
  buyOrder?: Order | null;
  sellOrder?: Order | null;
};

const USER_SELECT = 'name fullName email phone companyName profilePicture';
const AUTO_REJECT_NOTES =
  'Automatically rejected because the broker did not respond before the request expired.';

@Injectable()
export class DealRoomService {
  constructor(
    @InjectModel(DealRoom.name) private dealRoomModel: Model<DealRoom>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(License.name) private licenseModel: Model<License>,
    @InjectModel(BrokerProfile.name)
    private brokerProfileModel: Model<BrokerProfile>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    private readonly notificationsService: NotificationsService,
  ) {}

  private toObjectId(id?: string): Types.ObjectId | undefined {
    if (!id) return undefined;
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException(`Invalid ObjectId: ${id}`);
    }
    return new Types.ObjectId(id);
  }

  async getMyBrokerCommissionPaidSummary(userId: string) {
    const userObjectId = this.toObjectId(userId);
    if (!userObjectId) {
      throw new BadRequestException('Invalid user');
    }

    const [buyerSide, sellerSide] = await Promise.all([
      this.sumPaidBrokerCommissionForSide(
        'buyerId',
        'buyerBrokerCommission',
        userObjectId,
      ),
      this.sumPaidBrokerCommissionForSide(
        'sellerId',
        'sellerBrokerCommission',
        userObjectId,
      ),
    ]);

    return {
      success: true,
      data: {
        totalPaid: buyerSide.totalPaid + sellerSide.totalPaid,
        totalDeals: buyerSide.totalDeals + sellerSide.totalDeals,
        buyerSidePaid: buyerSide.totalPaid,
        buyerSideDeals: buyerSide.totalDeals,
        sellerSidePaid: sellerSide.totalPaid,
        sellerSideDeals: sellerSide.totalDeals,
      },
    };
  }

  private async sumPaidBrokerCommissionForSide(
    partyField: 'buyerId' | 'sellerId',
    commissionField: 'buyerBrokerCommission' | 'sellerBrokerCommission',
    userObjectId: Types.ObjectId,
  ) {
    const [summary] = await this.dealRoomModel
      .aggregate<{ totalPaid: number; totalDeals: number }>([
        {
          $match: {
            [partyField]: userObjectId,
            [`${commissionField}.paymentStatus`]:
              BrokerCommissionPaymentStatus.PAID,
          },
        },
        {
          $group: {
            _id: null,
            totalPaid: {
              $sum: { $ifNull: [`$${commissionField}.amount`, 0] },
            },
            totalDeals: { $sum: 1 },
          },
        },
      ])
      .exec();

    return {
      totalPaid: summary?.totalPaid ?? 0,
      totalDeals: summary?.totalDeals ?? 0,
    };
  }

  private activeBrokerLicenseFilter(userId: string) {
    return {
      userId: new Types.ObjectId(userId),
      type: LicenseType.BROKER,
      status: LicenseStatus.ACTIVE,
      $or: [
        { expiryDate: { $exists: false } },
        { expiryDate: null },
        { expiryDate: { $gt: new Date() } },
      ],
    };
  }

  private async assertActiveBroker(userId?: string) {
    if (!userId) return;
    const license = await this.licenseModel
      .findOne(this.activeBrokerLicenseFilter(userId))
      .lean()
      .exec();
    if (!license) {
      throw new BadRequestException(
        'Assigned broker must have an active broker license',
      );
    }
  }

  private async getTradeContext(
    dto: CreateDealRoomDto,
  ): Promise<LeanTradeContext> {
    const trade = dto.tradeId
      ? await this.tradeModel.findById(dto.tradeId).exec()
      : null;

    const buyOrderId = dto.buyOrderId ?? trade?.buyOrderId?.toString();
    const sellOrderId = dto.sellOrderId ?? trade?.sellOrderId?.toString();

    const [buyOrder, sellOrder] = await Promise.all([
      buyOrderId ? this.orderModel.findById(buyOrderId).exec() : null,
      sellOrderId ? this.orderModel.findById(sellOrderId).exec() : null,
    ]);

    return { trade, buyOrder, sellOrder };
  }

  private inferBuyerId(
    dto: CreateDealRoomDto,
    buyOrder: Order | null | undefined,
  ): string | undefined {
    return dto.buyerId ?? buyOrder?.userId?.toString();
  }

  private inferSellerId(
    dto: CreateDealRoomDto,
    sellOrder: Order | null | undefined,
  ): string | undefined {
    return dto.sellerId ?? sellOrder?.userId?.toString();
  }

  private participantPayload(
    buyerId: string,
    sellerId: string,
    dto: Pick<
      CreateDealRoomDto,
      'buyerBrokerId' | 'sellerBrokerId' | 'commonBrokerId'
    >,
  ) {
    const participants = [
      {
        userId: new Types.ObjectId(buyerId),
        role: DealRoomParticipantRole.BUYER,
        status: DealRoomParticipantStatus.ACCEPTED,
        respondedAt: new Date(),
      },
      {
        userId: new Types.ObjectId(sellerId),
        role: DealRoomParticipantRole.SELLER,
        status: DealRoomParticipantStatus.ACCEPTED,
        respondedAt: new Date(),
      },
    ];

    if (dto.buyerBrokerId) {
      participants.push({
        userId: new Types.ObjectId(dto.buyerBrokerId),
        role: DealRoomParticipantRole.BUYER_BROKER,
        status: DealRoomParticipantStatus.INVITED,
        respondedAt: undefined,
      });
    }
    if (dto.sellerBrokerId) {
      participants.push({
        userId: new Types.ObjectId(dto.sellerBrokerId),
        role: DealRoomParticipantRole.SELLER_BROKER,
        status: DealRoomParticipantStatus.INVITED,
        respondedAt: undefined,
      });
    }
    if (dto.commonBrokerId) {
      participants.push({
        userId: new Types.ObjectId(dto.commonBrokerId),
        role: DealRoomParticipantRole.COMMON_BROKER,
        status: DealRoomParticipantStatus.INVITED,
        respondedAt: undefined,
      });
    }

    return participants;
  }

  private inferAssignmentMode(
    buyerBrokerId?: string,
    sellerBrokerId?: string,
    commonBrokerId?: string,
  ): BrokerAssignmentMode {
    if (commonBrokerId) {
      return BrokerAssignmentMode.COMMON_INTRODUCING;
    }
    if (buyerBrokerId && sellerBrokerId && buyerBrokerId === sellerBrokerId) {
      return BrokerAssignmentMode.COMMON_INTRODUCING;
    }
    if (buyerBrokerId && sellerBrokerId) {
      return BrokerAssignmentMode.BOTH_SIDES;
    }
    if (buyerBrokerId) {
      return BrokerAssignmentMode.BUYER_SIDE;
    }
    if (sellerBrokerId) {
      return BrokerAssignmentMode.SELLER_SIDE;
    }
    return BrokerAssignmentMode.DIRECT;
  }

  private validateAssignmentMode(
    assignmentMode: BrokerAssignmentMode,
    dto: Pick<
      CreateDealRoomDto,
      'buyerBrokerId' | 'sellerBrokerId' | 'commonBrokerId'
    >,
  ) {
    if (assignmentMode === BrokerAssignmentMode.DIRECT) {
      return;
    }
    if (
      assignmentMode === BrokerAssignmentMode.BUYER_SIDE &&
      !dto.buyerBrokerId
    ) {
      throw new BadRequestException('buyerBrokerId is required for buyer_side');
    }
    if (
      assignmentMode === BrokerAssignmentMode.SELLER_SIDE &&
      !dto.sellerBrokerId
    ) {
      throw new BadRequestException(
        'sellerBrokerId is required for seller_side',
      );
    }
    if (
      assignmentMode === BrokerAssignmentMode.BOTH_SIDES &&
      (!dto.buyerBrokerId || !dto.sellerBrokerId)
    ) {
      throw new BadRequestException(
        'buyerBrokerId and sellerBrokerId are required for both_sides',
      );
    }
    if (
      assignmentMode === BrokerAssignmentMode.COMMON_INTRODUCING &&
      !dto.commonBrokerId
    ) {
      throw new BadRequestException(
        'commonBrokerId is required for common_introducing',
      );
    }
  }

  private assertParticipant(room: DealRoom, userId: string) {
    const participant = room.participants.find(
      (p) => p.userId.toString() === userId,
    );
    if (
      !participant ||
      participant.status === DealRoomParticipantStatus.REMOVED
    ) {
      throw new ForbiddenException('You are not part of this deal room');
    }
    if (participant.status === DealRoomParticipantStatus.REJECTED) {
      throw new ForbiddenException('You have rejected this deal assignment');
    }
  }

  private isBrokerRole(role?: DealRoomParticipantRole) {
    return [
      DealRoomParticipantRole.BUYER_BROKER,
      DealRoomParticipantRole.SELLER_BROKER,
      DealRoomParticipantRole.COMMON_BROKER,
    ].includes(role!);
  }

  private roleForBrokerSide(side: DealRoomBrokerSide) {
    if (side === DealRoomBrokerSide.BUYER) {
      return DealRoomParticipantRole.BUYER_BROKER;
    }
    if (side === DealRoomBrokerSide.SELLER) {
      return DealRoomParticipantRole.SELLER_BROKER;
    }
    return DealRoomParticipantRole.COMMON_BROKER;
  }

  private brokerSideForRole(role: DealRoomParticipantRole) {
    if (role === DealRoomParticipantRole.BUYER_BROKER) {
      return DealRoomBrokerSide.BUYER;
    }
    if (role === DealRoomParticipantRole.SELLER_BROKER) {
      return DealRoomBrokerSide.SELLER;
    }
    if (role === DealRoomParticipantRole.COMMON_BROKER) {
      return DealRoomBrokerSide.COMMON;
    }
    return undefined;
  }

  /** True when the broker was assigned directly on the deal room (not via an order). */
  private hasRoomLevelAssignment(
    room: DealRoom,
    brokerId: string,
    side: DealRoomBrokerSide,
  ) {
    const hasManualAssignment = (room.brokerAssignmentHistory ?? []).some(
      (h) =>
        h.brokerId?.toString() === brokerId &&
        (h.side === side || h.side === DealRoomBrokerSide.COMMON) &&
        !!h.assignedBy,
    );
    if (hasManualAssignment) return true;

    return this.hasAcceptedRoomAssignmentEvidence(room, brokerId, side);
  }

  private latestBrokerAssignmentForSide(
    room: DealRoom,
    side: DealRoomBrokerSide,
  ) {
    return [...(room.brokerAssignmentHistory ?? [])]
      .filter((h) => h.side === side || h.side === DealRoomBrokerSide.COMMON)
      .sort((a, b) => {
        const aTime = new Date(a.respondedAt ?? a.assignedAt ?? 0).getTime();
        const bTime = new Date(b.respondedAt ?? b.assignedAt ?? 0).getTime();
        return bTime - aTime;
      })[0];
  }

  private acceptedBrokerIdFromRoomEvidence(
    room: DealRoom,
    side: DealRoomBrokerSide,
  ) {
    const latest = this.latestBrokerAssignmentForSide(room, side);
    if (latest) {
      return latest.status === DealRoomParticipantStatus.ACCEPTED
        ? latest.brokerId?.toString()
        : undefined;
    }

    return (room.participants ?? [])
      .find(
        (p) =>
          p.status === DealRoomParticipantStatus.ACCEPTED &&
          (this.brokerSideForRole(p.role) === side ||
            p.role === DealRoomParticipantRole.COMMON_BROKER),
      )
      ?.userId?.toString();
  }

  private hasAcceptedRoomAssignmentEvidence(
    room: DealRoom,
    brokerId: string,
    side: DealRoomBrokerSide,
  ) {
    return this.acceptedBrokerIdFromRoomEvidence(room, side) === brokerId;
  }

  /** True when the order owner re-invited this broker after their last response. */
  private orderReinvitedAfter(
    order: Order | null | undefined,
    brokerUserId: string,
    respondedAt?: Date,
  ) {
    return !!(
      order &&
      order.brokerAssigned === OrderBrokerAssignedStatus.ASSIGNED &&
      order.brokerId?.toString() === brokerUserId &&
      order.brokerAssignedAt &&
      (!respondedAt ||
        new Date(order.brokerAssignedAt).getTime() >
          new Date(respondedAt).getTime())
    );
  }

  private recordBrokerAssignmentHistory(
    room: DealRoom,
    params: {
      brokerId: string;
      side: DealRoomBrokerSide;
      status?: DealRoomParticipantStatus;
      assignedBy?: string;
      assignedFromOrderId?: string;
      respondedAt?: Date;
      notes?: string;
    },
  ) {
    room.brokerAssignmentHistory ??= [];
    const role = this.roleForBrokerSide(params.side);
    const now = new Date();
    const existing = [...room.brokerAssignmentHistory]
      .reverse()
      .find(
        (h) =>
          h.brokerId?.toString() === params.brokerId &&
          h.side === params.side &&
          h.status === DealRoomParticipantStatus.INVITED,
      );

    if (existing) {
      existing.status = params.status ?? existing.status;
      existing.respondedAt = params.respondedAt ?? existing.respondedAt;
      existing.notes = params.notes ?? existing.notes;
      return;
    }

    room.brokerAssignmentHistory.push({
      brokerId: new Types.ObjectId(params.brokerId),
      side: params.side,
      role,
      status: params.status ?? DealRoomParticipantStatus.INVITED,
      assignedBy: params.assignedBy
        ? new Types.ObjectId(params.assignedBy)
        : undefined,
      assignedFromOrderId: params.assignedFromOrderId
        ? new Types.ObjectId(params.assignedFromOrderId)
        : undefined,
      assignedAt: now,
      respondedAt: params.respondedAt,
      notes: params.notes,
    });
  }

  private getBrokerInviteAssignedAt(
    room: DealRoom,
    brokerId: string,
    role: DealRoomParticipantRole,
  ) {
    return [...(room.brokerAssignmentHistory ?? [])]
      .filter(
        (item) =>
          item.brokerId?.toString() === brokerId &&
          item.role === role &&
          item.status === DealRoomParticipantStatus.INVITED,
      )
      .sort(
        (a, b) =>
          new Date(b.assignedAt ?? 0).getTime() -
          new Date(a.assignedAt ?? 0).getTime(),
      )[0]?.assignedAt;
  }

  private async expireStaleBrokerInvitesForRole(
    userId: string,
    role: 'buyer' | 'seller' | 'broker',
  ) {
    const userObjectId = new Types.ObjectId(userId);
    const cutoff = new Date(Date.now() - getBrokerAssignmentResponseWindowMs());
    const roleFilter =
      role === 'buyer'
        ? { buyerId: userObjectId }
        : role === 'seller'
          ? { sellerId: userObjectId }
          : {
              participants: {
                $elemMatch: {
                  userId: userObjectId,
                  status: DealRoomParticipantStatus.INVITED,
                },
              },
            };

    const rooms = await this.dealRoomModel
      .find({
        $and: [
          roleFilter,
          {
            participants: {
              $elemMatch: {
                role: {
                  $in: [
                    DealRoomParticipantRole.BUYER_BROKER,
                    DealRoomParticipantRole.SELLER_BROKER,
                    DealRoomParticipantRole.COMMON_BROKER,
                  ],
                },
                status: DealRoomParticipantStatus.INVITED,
              },
            },
          },
          {
            brokerAssignmentHistory: {
              $elemMatch: {
                status: DealRoomParticipantStatus.INVITED,
                assignedAt: { $lte: cutoff },
              },
            },
          },
        ],
      })
      .exec();

    for (const room of rooms) {
      const invitedParticipants = (room.participants ?? []).filter(
        (participant) =>
          [
            DealRoomParticipantRole.BUYER_BROKER,
            DealRoomParticipantRole.SELLER_BROKER,
            DealRoomParticipantRole.COMMON_BROKER,
          ].includes(participant.role),
      );

      for (const participant of invitedParticipants) {
        if (participant.status !== DealRoomParticipantStatus.INVITED) continue;
        const brokerId = participant.userId.toString();
        if (role === 'broker' && brokerId !== userId) continue;
        const assignedAt = this.getBrokerInviteAssignedAt(
          room,
          brokerId,
          participant.role,
        );
        if (!assignedAt || new Date(assignedAt).getTime() > cutoff.getTime()) {
          continue;
        }
        await this.brokerRejectDeal(
          brokerId,
          room._id.toString(),
          AUTO_REJECT_NOTES,
        );
      }
    }
  }

  private updateBrokerAssignmentHistoryResponse(
    room: DealRoom,
    brokerId: string,
    role: DealRoomParticipantRole,
    status: DealRoomParticipantStatus,
    notes?: string,
  ) {
    const side = this.brokerSideForRole(role);
    if (!side) return;

    room.brokerAssignmentHistory ??= [];
    const respondedAt = new Date();
    const existing = [...room.brokerAssignmentHistory]
      .reverse()
      .find(
        (h) =>
          h.brokerId?.toString() === brokerId &&
          h.side === side &&
          h.status === DealRoomParticipantStatus.INVITED,
      );

    if (existing) {
      existing.status = status;
      existing.respondedAt = respondedAt;
      existing.notes = notes;
      return;
    }

    this.recordBrokerAssignmentHistory(room, {
      brokerId,
      side,
      status,
      respondedAt,
      notes,
    });
  }

  private async commissionForBroker(
    brokerUserId: string,
    tradeValue: number,
    existing?: BrokerSideCommission,
  ): Promise<BrokerSideCommission> {
    const profile = await this.brokerProfileModel
      .findOne({ userId: new Types.ObjectId(brokerUserId) })
      .select('defaultCommissionRatePercent')
      .lean()
      .exec();
    const ratePercent = profile?.defaultCommissionRatePercent ?? 1;
    const amount = Math.round((tradeValue * ratePercent) / 100);
    return {
      ...existing,
      ratePercent,
      amount,
      currency: existing?.currency ?? 'INR',
      paymentStatus:
        existing?.paymentStatus ?? BrokerCommissionPaymentStatus.PENDING,
      trigger: existing?.trigger ?? BrokerCommissionTrigger.DEAL_ONGOING,
    };
  }

  private brokerIdFromOrderDoc(order: Order | null): string | undefined {
    if (
      !order ||
      ![
        OrderBrokerAssignedStatus.ASSIGNED,
        OrderBrokerAssignedStatus.ACCEPTED,
      ].includes(order.brokerAssigned) ||
      !order.brokerId
    ) {
      return undefined;
    }
    return order.brokerId.toString();
  }

  private brokerParticipantStatusFromOrder(
    order: Order | null,
  ): DealRoomParticipantStatus | undefined {
    if (!order?.brokerId) return undefined;
    if (order.brokerAssigned === OrderBrokerAssignedStatus.ACCEPTED) {
      return DealRoomParticipantStatus.ACCEPTED;
    }
    if (order.brokerAssigned === OrderBrokerAssignedStatus.ASSIGNED) {
      return DealRoomParticipantStatus.INVITED;
    }
    if (order.brokerAssigned === OrderBrokerAssignedStatus.REJECTED) {
      return DealRoomParticipantStatus.REJECTED;
    }
    return undefined;
  }

  /**
   * Keeps deal room in sync when buy/sell orders get a broker assigned/unassigned **after** match.
   * Otherwise the room was created at trade time with stale broker fields.
   */
  async syncDealRoomBrokersFromOrder(orderId: string): Promise<{
    synced: boolean;
    dealRoomId?: string;
    dealRoomIds?: string[];
    reason?: string;
  }> {
    if (!Types.ObjectId.isValid(orderId)) {
      return { synced: false, reason: 'invalid_order_id' };
    }

    const oid = new Types.ObjectId(orderId);
    const rooms = await this.dealRoomModel
      .find({
        $or: [{ buyOrderId: oid }, { sellOrderId: oid }],
      })
      .exec();

    if (rooms.length === 0) {
      return { synced: false, reason: 'no_deal_room_for_order' };
    }

    const syncedRoomIds: string[] = [];
    const uniqueRoomIds = [
      ...new Set(rooms.map((room) => room._id.toString())),
    ];

    for (const roomId of uniqueRoomIds) {
      const synced = await this.syncBrokerStateOnRoom(roomId);
      if (synced) syncedRoomIds.push(roomId);
    }

    return {
      synced: syncedRoomIds.length > 0,
      dealRoomId: syncedRoomIds[0],
      dealRoomIds: syncedRoomIds,
    };
  }

  private async syncBrokerStateOnRoom(
    roomId: string,
    attempt = 1,
  ): Promise<boolean> {
    const room = await this.dealRoomModel.findById(roomId).exec();
    if (!room) return false;

    try {
      const [buyOrder, sellOrder] = await Promise.all([
        room.buyOrderId
          ? this.orderModel.findById(room.buyOrderId).exec()
          : null,
        room.sellOrderId
          ? this.orderModel.findById(room.sellOrderId).exec()
          : null,
      ]);

      const buyerOrderBrokerId = this.brokerIdFromOrderDoc(buyOrder);
      const sellerOrderBrokerId = this.brokerIdFromOrderDoc(sellOrder);
      const buyerBrokerStatus = this.brokerParticipantStatusFromOrder(buyOrder);
      const sellerBrokerStatus =
        this.brokerParticipantStatusFromOrder(sellOrder);
      const rejectedBuyerBrokerIdStr =
        buyerBrokerStatus === DealRoomParticipantStatus.REJECTED
          ? buyOrder?.brokerId?.toString()
          : undefined;
      const rejectedSellerBrokerIdStr =
        sellerBrokerStatus === DealRoomParticipantStatus.REJECTED
          ? sellOrder?.brokerId?.toString()
          : undefined;

      // Brokers assigned directly on the deal room (by the buyer/seller from
      // the deals tab) have no order backing them — preserve those instead of
      // wiping them every time the room is re-synced from its orders.
      const roomBuyerCandidate =
        room.buyerBrokerId?.toString() ??
        room.invitedBuyerBrokerId?.toString() ??
        room.commonBrokerId?.toString() ??
        room.invitedCommonBrokerId?.toString() ??
        this.acceptedBrokerIdFromRoomEvidence(room, DealRoomBrokerSide.BUYER);
      const roomSellerCandidate =
        room.sellerBrokerId?.toString() ??
        room.invitedSellerBrokerId?.toString() ??
        room.commonBrokerId?.toString() ??
        room.invitedCommonBrokerId?.toString() ??
        this.acceptedBrokerIdFromRoomEvidence(room, DealRoomBrokerSide.SELLER);

      const hasRoomLevelBuyer =
        !!roomBuyerCandidate &&
        // Allow order-level rejection to evict a broker only when the room's
        // own history does NOT show them as accepted. If the room accepted the
        // broker (history/participants evidence), the stale order rejection flag
        // must not override that.
        (roomBuyerCandidate !== rejectedBuyerBrokerIdStr ||
          this.hasAcceptedRoomAssignmentEvidence(
            room,
            roomBuyerCandidate,
            DealRoomBrokerSide.BUYER,
          )) &&
        this.hasRoomLevelAssignment(
          room,
          roomBuyerCandidate,
          DealRoomBrokerSide.BUYER,
        );
      const hasRoomLevelSeller =
        !!roomSellerCandidate &&
        (roomSellerCandidate !== rejectedSellerBrokerIdStr ||
          this.hasAcceptedRoomAssignmentEvidence(
            room,
            roomSellerCandidate,
            DealRoomBrokerSide.SELLER,
          )) &&
        this.hasRoomLevelAssignment(
          room,
          roomSellerCandidate,
          DealRoomBrokerSide.SELLER,
        );

      const preservedBuyerId =
        !buyerOrderBrokerId && hasRoomLevelBuyer ? roomBuyerCandidate : undefined;
      const preservedSellerId =
        !sellerOrderBrokerId && hasRoomLevelSeller ? roomSellerCandidate : undefined;

      const effBuyerBrokerId = buyerOrderBrokerId ?? preservedBuyerId;
      const effSellerBrokerId = sellerOrderBrokerId ?? preservedSellerId;

      // A side counts as accepted when the broker accepted the order
      // assignment or already accepted that side on the deal room itself.
      const buyerAccepted =
        !!effBuyerBrokerId &&
        ((buyerOrderBrokerId === effBuyerBrokerId &&
          buyerBrokerStatus === DealRoomParticipantStatus.ACCEPTED) ||
          room.buyerBrokerId?.toString() === effBuyerBrokerId ||
          room.commonBrokerId?.toString() === effBuyerBrokerId ||
          this.hasAcceptedRoomAssignmentEvidence(
            room,
            effBuyerBrokerId,
            DealRoomBrokerSide.BUYER,
          ));
      const sellerAccepted =
        !!effSellerBrokerId &&
        ((sellerOrderBrokerId === effSellerBrokerId &&
          sellerBrokerStatus === DealRoomParticipantStatus.ACCEPTED) ||
          room.sellerBrokerId?.toString() === effSellerBrokerId ||
          room.commonBrokerId?.toString() === effSellerBrokerId ||
          this.hasAcceptedRoomAssignmentEvidence(
            room,
            effSellerBrokerId,
            DealRoomBrokerSide.SELLER,
          ));

      // Same broker on both sides means a common (introducing) broker.
      const commonBrokerIdStr =
        effBuyerBrokerId &&
        effSellerBrokerId &&
        effBuyerBrokerId === effSellerBrokerId
          ? effBuyerBrokerId
          : undefined;


      await Promise.all([
        this.assertActiveBroker(buyerOrderBrokerId),
        this.assertActiveBroker(sellerOrderBrokerId),
      ]);

      const prevAccBuyer = room.buyerBrokerId?.toString();
      const prevAccSeller = room.sellerBrokerId?.toString();
      const prevInvBuyer = room.invitedBuyerBrokerId?.toString();
      const prevInvSeller = room.invitedSellerBrokerId?.toString();
      const prevAccCommon = room.commonBrokerId?.toString();
      const prevInvCommon = room.invitedCommonBrokerId?.toString();
      const tradeValue = (room.price ?? 0) * (room.quantity ?? 0);

      const applyBuyerSide = async (brokerId?: string, accepted?: boolean) => {
        if (!brokerId) {
          room.set('invitedBuyerBrokerId', undefined);
          if (room.buyerBrokerId) {
            room.set('buyerBrokerId', undefined);
            room.buyerBrokerCommission = undefined;
          }
          return;
        }
        if (accepted) {
          if (room.buyerBrokerId?.toString() !== brokerId) {
            room.buyerBrokerId = new Types.ObjectId(brokerId);
          }
          room.buyerBrokerCommission = await this.commissionForBroker(
            brokerId,
            tradeValue,
            room.buyerBrokerCommission,
          );
          room.set('invitedBuyerBrokerId', undefined);
          return;
        }
        if (room.buyerBrokerId) {
          room.set('buyerBrokerId', undefined);
          room.buyerBrokerCommission = undefined;
        }
        room.invitedBuyerBrokerId = new Types.ObjectId(brokerId);
      };

      const applySellerSide = async (brokerId?: string, accepted?: boolean) => {
        if (!brokerId) {
          room.set('invitedSellerBrokerId', undefined);
          if (room.sellerBrokerId) {
            room.set('sellerBrokerId', undefined);
            room.sellerBrokerCommission = undefined;
          }
          return;
        }
        if (accepted) {
          if (room.sellerBrokerId?.toString() !== brokerId) {
            room.sellerBrokerId = new Types.ObjectId(brokerId);
          }
          room.sellerBrokerCommission = await this.commissionForBroker(
            brokerId,
            tradeValue,
            room.sellerBrokerCommission,
          );
          room.set('invitedSellerBrokerId', undefined);
          return;
        }
        if (room.sellerBrokerId) {
          room.set('sellerBrokerId', undefined);
          room.sellerBrokerCommission = undefined;
        }
        room.invitedSellerBrokerId = new Types.ObjectId(brokerId);
      };

      if (commonBrokerIdStr) {
        if (buyerAccepted && sellerAccepted) {
          room.commonBrokerId = new Types.ObjectId(commonBrokerIdStr);
          room.set('buyerBrokerId', undefined);
          room.set('sellerBrokerId', undefined);
          room.set('invitedBuyerBrokerId', undefined);
          room.set('invitedSellerBrokerId', undefined);
          room.set('invitedCommonBrokerId', undefined);
          room.buyerBrokerCommission = await this.commissionForBroker(
            commonBrokerIdStr,
            tradeValue,
            room.buyerBrokerCommission,
          );
          room.sellerBrokerCommission = await this.commissionForBroker(
            commonBrokerIdStr,
            tradeValue,
            room.sellerBrokerCommission,
          );
        } else if (!buyerAccepted && !sellerAccepted) {
          room.set('commonBrokerId', undefined);
          room.set('buyerBrokerId', undefined);
          room.set('sellerBrokerId', undefined);
          room.set('invitedBuyerBrokerId', undefined);
          room.set('invitedSellerBrokerId', undefined);
          room.invitedCommonBrokerId = new Types.ObjectId(commonBrokerIdStr);
        } else {
          // Same broker on both sides with exactly one side accepted —
          // keep per-side fields so the accepted mandate stays visible
          // while the other side's invite remains pending.
          room.set('commonBrokerId', undefined);
          room.set('invitedCommonBrokerId', undefined);
          await applyBuyerSide(commonBrokerIdStr, buyerAccepted);
          await applySellerSide(commonBrokerIdStr, sellerAccepted);
        }
      } else {
        await applyBuyerSide(effBuyerBrokerId, buyerAccepted);
        await applySellerSide(effSellerBrokerId, sellerAccepted);
        room.set('invitedCommonBrokerId', undefined);
        if (room.commonBrokerId) {
          room.set('commonBrokerId', undefined);
        }
      }

      const effBuyer =
        room.buyerBrokerId?.toString() ?? room.invitedBuyerBrokerId?.toString();
      const effSeller =
        room.sellerBrokerId?.toString() ??
        room.invitedSellerBrokerId?.toString();
      const effCommon =
        room.commonBrokerId?.toString() ??
        room.invitedCommonBrokerId?.toString();

      room.assignmentMode = this.inferAssignmentMode(
        effBuyer,
        effSeller,
        effCommon,
      );
      room.coordinationChecklist = mergeChecklistPreservingProgress(
        room.coordinationChecklist,
        buildCoordinationChecklist(room.assignmentMode),
      );

      const buyerId = room.buyerId.toString();
      const sellerId = room.sellerId.toString();
      const fresh = this.participantPayload(buyerId, sellerId, {
        buyerBrokerId: effBuyer,
        sellerBrokerId: effSeller,
        commonBrokerId: effCommon,
      });

      const oldMap = new Map(
        room.participants.map((p) => [`${p.role}:${p.userId.toString()}`, p]),
      );
      for (const np of fresh) {
        const old = oldMap.get(`${np.role}:${np.userId.toString()}`);
        if (old) {
          np.status = old.status;
          np.respondedAt = old.respondedAt;
          if (old.notes !== undefined) {
            (np as { notes?: string }).notes = old.notes;
          }
        }
        const npUserId = np.userId.toString();
        if (np.role === DealRoomParticipantRole.BUYER_BROKER) {
          if (npUserId === effBuyerBrokerId && buyerAccepted) {
            np.status = DealRoomParticipantStatus.ACCEPTED;
            np.respondedAt =
              old?.respondedAt ?? buyOrder?.brokerRespondedAt ?? new Date();
          } else if (
            old?.status === DealRoomParticipantStatus.REJECTED &&
            this.orderReinvitedAfter(buyOrder, npUserId, old.respondedAt)
          ) {
            // The buyer re-invited this broker after a rejection — reopen.
            np.status = DealRoomParticipantStatus.INVITED;
            np.respondedAt = undefined;
            (np as { notes?: string }).notes = undefined;
          }
        }
        if (np.role === DealRoomParticipantRole.SELLER_BROKER) {
          if (npUserId === effSellerBrokerId && sellerAccepted) {
            np.status = DealRoomParticipantStatus.ACCEPTED;
            np.respondedAt =
              old?.respondedAt ?? sellOrder?.brokerRespondedAt ?? new Date();
          } else if (
            old?.status === DealRoomParticipantStatus.REJECTED &&
            this.orderReinvitedAfter(sellOrder, npUserId, old.respondedAt)
          ) {
            np.status = DealRoomParticipantStatus.INVITED;
            np.respondedAt = undefined;
            (np as { notes?: string }).notes = undefined;
          }
        }
        if (np.role === DealRoomParticipantRole.COMMON_BROKER) {
          if (buyerAccepted && sellerAccepted) {
            np.status = DealRoomParticipantStatus.ACCEPTED;
            np.respondedAt =
              old?.respondedAt ??
              buyOrder?.brokerRespondedAt ??
              sellOrder?.brokerRespondedAt ??
              new Date();
          } else if (
            old?.status === DealRoomParticipantStatus.REJECTED &&
            (this.orderReinvitedAfter(buyOrder, npUserId, old.respondedAt) ||
              this.orderReinvitedAfter(sellOrder, npUserId, old.respondedAt))
          ) {
            np.status = DealRoomParticipantStatus.INVITED;
            np.respondedAt = undefined;
            (np as { notes?: string }).notes = undefined;
          }
        }
      }
      room.participants = fresh;

      const nextInvBuyer = room.invitedBuyerBrokerId?.toString();
      const nextInvSeller = room.invitedSellerBrokerId?.toString();
      const nextInvCommon = room.invitedCommonBrokerId?.toString();

      if (nextInvCommon && nextInvCommon !== prevInvCommon) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: nextInvCommon,
          side: DealRoomBrokerSide.COMMON,
        });
      }

      if (nextInvBuyer && nextInvBuyer !== prevInvBuyer) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: nextInvBuyer,
          side: DealRoomBrokerSide.BUYER,
          assignedFromOrderId:
            buyerOrderBrokerId === nextInvBuyer
              ? buyOrder?._id?.toString()
              : undefined,
        });
      }

      if (nextInvSeller && nextInvSeller !== prevInvSeller) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: nextInvSeller,
          side: DealRoomBrokerSide.SELLER,
          assignedFromOrderId:
            sellerOrderBrokerId === nextInvSeller
              ? sellOrder?._id?.toString()
              : undefined,
        });
      }

      const resolveInviteOutcome = (
        brokerId: string,
        accepted: boolean,
        rejectedId?: string,
        rejectionNotes?: string,
        removedNotes?: string,
      ) =>
        accepted
          ? {
              status: DealRoomParticipantStatus.ACCEPTED,
              notes: undefined as string | undefined,
            }
          : rejectedId === brokerId
            ? {
                status: DealRoomParticipantStatus.REJECTED,
                notes: rejectionNotes,
              }
            : {
                status: DealRoomParticipantStatus.REMOVED,
                notes: removedNotes,
              };

      if (prevInvBuyer && prevInvBuyer !== nextInvBuyer) {
        const outcome = resolveInviteOutcome(
          prevInvBuyer,
          room.buyerBrokerId?.toString() === prevInvBuyer ||
            room.commonBrokerId?.toString() === prevInvBuyer,
          rejectedBuyerBrokerIdStr,
          buyOrder?.brokerResponseNotes,
          'Buyer-side broker invite was replaced or removed.',
        );
        this.recordBrokerAssignmentHistory(room, {
          brokerId: prevInvBuyer,
          side: DealRoomBrokerSide.BUYER,
          status: outcome.status,
          notes: outcome.notes,
        });
      }

      if (prevInvSeller && prevInvSeller !== nextInvSeller) {
        const outcome = resolveInviteOutcome(
          prevInvSeller,
          room.sellerBrokerId?.toString() === prevInvSeller ||
            room.commonBrokerId?.toString() === prevInvSeller,
          rejectedSellerBrokerIdStr,
          sellOrder?.brokerResponseNotes,
          'Seller-side broker invite was replaced or removed.',
        );
        this.recordBrokerAssignmentHistory(room, {
          brokerId: prevInvSeller,
          side: DealRoomBrokerSide.SELLER,
          status: outcome.status,
          notes: outcome.notes,
        });
      }

      if (prevInvCommon && prevInvCommon !== nextInvCommon) {
        const acceptedAsCommon =
          room.commonBrokerId?.toString() === prevInvCommon;
        const stillPartiallyEngaged =
          room.buyerBrokerId?.toString() === prevInvCommon ||
          room.sellerBrokerId?.toString() === prevInvCommon ||
          nextInvBuyer === prevInvCommon ||
          nextInvSeller === prevInvCommon;
        this.recordBrokerAssignmentHistory(room, {
          brokerId: prevInvCommon,
          side: DealRoomBrokerSide.COMMON,
          status: acceptedAsCommon
            ? DealRoomParticipantStatus.ACCEPTED
            : DealRoomParticipantStatus.REMOVED,
          notes: acceptedAsCommon
            ? undefined
            : stillPartiallyEngaged
              ? 'Common broker invite was split into per-side assignments.'
              : 'Common broker invite was replaced or removed.',
        });
      }

      if (nextInvCommon && nextInvCommon !== prevInvCommon) {
        const broker = await this.userModel
          .findById(nextInvCommon)
          .select('fullName name')
          .lean()
          .exec();
        const name = broker?.fullName || broker?.name || 'Broker';
        this.pushSystemMessage(
          room,
          `${name} was invited as common broker (pending acceptance).`,
          nextInvCommon,
          DealRoomParticipantRole.COMMON_BROKER,
        );
      }

      if (
        nextInvBuyer &&
        nextInvBuyer !== prevInvBuyer &&
        nextInvBuyer !== prevInvCommon
      ) {
        const broker = await this.userModel
          .findById(nextInvBuyer)
          .select('fullName name')
          .lean()
          .exec();
        const name = broker?.fullName || broker?.name || 'Broker';
        this.pushSystemMessage(
          room,
          `${name} was invited as buyer-side broker (pending acceptance).`,
          nextInvBuyer,
          DealRoomParticipantRole.BUYER_BROKER,
        );
      }

      if (
        nextInvSeller &&
        nextInvSeller !== prevInvSeller &&
        nextInvSeller !== prevInvCommon
      ) {
        const broker = await this.userModel
          .findById(nextInvSeller)
          .select('fullName name')
          .lean()
          .exec();
        const name = broker?.fullName || broker?.name || 'Broker';
        this.pushSystemMessage(
          room,
          `${name} was invited as seller-side broker (pending acceptance).`,
          nextInvSeller,
          DealRoomParticipantRole.SELLER_BROKER,
        );
      }

      if (!effBuyerBrokerId && (prevAccBuyer || prevInvBuyer)) {
        console.log(
          `[syncBrokerStateOnRoom] ⚠️  BUYER BROKER REMOVED — roomId=${roomId}`,
          {
            prevAccBuyer,
            prevInvBuyer,
            effBuyerBrokerId,
            buyerOrderBrokerId,
            roomBuyerCandidate,
            preservedBuyerId,
            hasRoomLevelBuyer,
            rejectedBuyerBrokerIdStr,
            buyerBrokerStatus,
            buyerAccepted,
            commonBrokerIdStr,
          },
        );
        this.pushSystemMessage(
          room,
          'Buyer-side broker assignment was removed from the order.',
          buyerId,
          DealRoomParticipantRole.BUYER,
        );
      }

      if (!effSellerBrokerId && (prevAccSeller || prevInvSeller)) {
        this.pushSystemMessage(
          room,
          'Seller-side broker assignment was removed from the order.',
          sellerId,
          DealRoomParticipantRole.SELLER,
        );
      }

      if (!commonBrokerIdStr && (prevAccCommon || prevInvCommon)) {
        this.pushSystemMessage(
          room,
          'Common broker assignment was removed from the order.',
          buyerId,
          DealRoomParticipantRole.BUYER,
        );
      }

      syncAllCommissionTriggers(room);
      this.syncBrokerCoordinationStatus(room);
      await room.save();
      return true;
    } catch (error) {
      const versionError =
        error instanceof Error && error.name === 'VersionError';
      if (versionError && attempt < 3) {
        return this.syncBrokerStateOnRoom(roomId, attempt + 1);
      }
      throw error;
    }
  }

  private async syncDealRoomBrokersFromRoomOrders(
    room: Pick<DealRoom, '_id' | 'buyOrderId' | 'sellOrderId'>,
  ) {
    const roomId = this.idString(room._id);
    if (roomId) {
      await this.syncBrokerStateOnRoom(roomId);
    }
  }

  private async syncDealRoomsForView(filter: Record<string, unknown>) {
    const rooms = await this.dealRoomModel
      .find(filter)
      .select('_id')
      .lean()
      .exec();

    const roomIds = [
      ...new Set(
        rooms
          .map((room) => this.idString(room._id))
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    for (const roomId of roomIds) {
      await this.syncBrokerStateOnRoom(roomId);
    }
  }

  private hasBrokerOnRoom(room: DealRoom) {
    return !!(
      room.buyerBrokerId ||
      room.sellerBrokerId ||
      room.invitedBuyerBrokerId ||
      room.invitedSellerBrokerId ||
      room.invitedCommonBrokerId ||
      room.commonBrokerId
    );
  }

  private syncBrokerCoordinationStatus(room: DealRoom) {
    if (room.status === DealRoomStatus.COMPLETED || room.closedAt) {
      room.brokerCoordinationStatus =
        BrokerCoordinationStatus.COORDINATION_COMPLETE;
      return;
    }

    if (!this.hasBrokerOnRoom(room)) {
      room.brokerCoordinationStatus = BrokerCoordinationStatus.COORDINATING;
      return;
    }

    const brokerParticipants = room.participants.filter((p) =>
      this.isBrokerRole(p.role),
    );
    if (
      brokerParticipants.some(
        (p) => p.status === DealRoomParticipantStatus.REJECTED,
      )
    ) {
      room.brokerCoordinationStatus = BrokerCoordinationStatus.BROKER_REJECTED;
      return;
    }
    if (room.coordinationCompletedAt) {
      room.brokerCoordinationStatus =
        BrokerCoordinationStatus.COORDINATION_COMPLETE;
      return;
    }
    if (
      brokerParticipants.length > 0 &&
      brokerParticipants.every(
        (p) => p.status === DealRoomParticipantStatus.ACCEPTED,
      )
    ) {
      room.brokerCoordinationStatus = BrokerCoordinationStatus.COORDINATING;
      return;
    }
    room.brokerCoordinationStatus =
      BrokerCoordinationStatus.PENDING_BROKER_ACCEPTANCE;
  }

  private pushSystemMessage(
    room: DealRoom,
    message: string,
    senderId?: string,
    senderRole: DealRoomParticipantRole = DealRoomParticipantRole.BUYER,
  ) {
    room.messages.push({
      senderId: new Types.ObjectId(senderId ?? room.buyerId),
      senderRole,
      type: DealRoomMessageType.SYSTEM,
      message,
      createdAt: new Date(),
    });
  }

  private idString(value?: unknown): string | undefined {
    if (!value) return undefined;
    if (
      typeof value === 'object' &&
      value !== null &&
      '_id' in value &&
      (value as { _id?: unknown })._id
    ) {
      return (value as { _id: { toString: () => string } })._id.toString();
    }
    return value.toString();
  }

  private dealRoomCode(room: DealRoom) {
    return room.dealCode ?? `D-${room._id.toString().slice(-4)}`;
  }

  private formatInr(amount?: number | null) {
    const value = Number(amount);
    if (!Number.isFinite(value)) return '₹0.00';

    return `₹${value.toFixed(2)}`;
  }

  private sideForParticipantRole(role?: DealRoomParticipantRole) {
    if (
      role === DealRoomParticipantRole.BUYER ||
      role === DealRoomParticipantRole.BUYER_BROKER
    ) {
      return 'buyer';
    }
    if (
      role === DealRoomParticipantRole.SELLER ||
      role === DealRoomParticipantRole.SELLER_BROKER
    ) {
      return 'seller';
    }
    return undefined;
  }

  private addNotificationRecipient(
    recipients: Array<{
      id: Types.ObjectId | string;
      side?: string;
      role: 'buyer' | 'seller' | 'broker';
    }>,
    recipient: {
      id?: Types.ObjectId | string;
      side?: string;
      role: 'buyer' | 'seller' | 'broker';
    },
  ) {
    const id = this.idString(recipient.id);
    if (
      !id ||
      recipients.some((existing) => this.idString(existing.id) === id)
    ) {
      return;
    }

    recipients.push({
      id,
      side: recipient.side,
      role: recipient.role,
    });
  }

  private async publishDealRoomNotification(
    room: DealRoom,
    recipientId: Types.ObjectId | string | undefined,
    input: {
      title: string;
      message: string;
      type?: NotificationType;
      event: string;
      side?: string;
      metadata?: Record<string, any>;
    },
  ) {
    const id = this.idString(recipientId);
    if (!id) return;

    await this.notificationsService.publishSafe({
      recipientId: id,
      recipientModel: 'User',
      title: input.title,
      message: input.message,
      type: input.type ?? NotificationType.INFO,
      channels: ['in_app', 'push'],
      metadata: {
        event: input.event,
        dealRoomId: room._id.toString(),
        dealCode: this.dealRoomCode(room),
        side: input.side,
        productName: room.symbol,
        ...input.metadata,
      },
      push: {
        title: input.title,
        body: input.message,
        data: {
          event: input.event,
          dealRoomId: room._id.toString(),
          side: input.side,
        },
      },
    });
  }

  private async notifyBrokerInviteResponse(
    room: DealRoom,
    brokerName: string,
    role: DealRoomParticipantRole,
    status:
      | DealRoomParticipantStatus.ACCEPTED
      | DealRoomParticipantStatus.REJECTED,
    notes?: string,
  ) {
    const accepted = status === DealRoomParticipantStatus.ACCEPTED;
    const expired = !accepted && notes === AUTO_REJECT_NOTES;
    const title = accepted
      ? 'Broker accepted'
      : expired
        ? 'Broker invite expired'
        : 'Broker rejected';
    const roleLabel =
      role === DealRoomParticipantRole.BUYER_BROKER
        ? 'buyer-side broker'
        : role === DealRoomParticipantRole.SELLER_BROKER
          ? 'seller-side broker'
          : 'common broker';
    const event = accepted
      ? 'broker_deal_accepted'
      : expired
        ? 'broker_deal_expired'
        : 'broker_deal_rejected';
    const message = expired
      ? `${brokerName}'s ${roleLabel} assignment for ${this.dealRoomCode(room)} expired before they responded.`
      : `${brokerName} ${accepted ? 'accepted' : 'rejected'} the ${roleLabel} assignment for ${this.dealRoomCode(room)}.`;

    const recipients =
      role === DealRoomParticipantRole.BUYER_BROKER
        ? [{ id: room.buyerId, side: 'buyer' }]
        : role === DealRoomParticipantRole.SELLER_BROKER
          ? [{ id: room.sellerId, side: 'seller' }]
          : [
              { id: room.buyerId, side: 'buyer' },
              { id: room.sellerId, side: 'seller' },
            ];

    await Promise.all(
      recipients.map((recipient) =>
        this.publishDealRoomNotification(room, recipient.id, {
          title,
          message,
          type: accepted ? NotificationType.SUCCESS : NotificationType.WARNING,
          event,
          side: recipient.side,
          metadata: {
            brokerName,
            brokerRole: role,
            brokerInviteStatus: status,
            notes,
          },
        }),
      ),
    );
  }

  private brokerRoleLabel(role: DealRoomParticipantRole) {
    if (role === DealRoomParticipantRole.BUYER_BROKER) {
      return 'buyer-side broker';
    }
    if (role === DealRoomParticipantRole.SELLER_BROKER) {
      return 'seller-side broker';
    }
    return 'common broker';
  }

  private brokerRoleSide(role: DealRoomParticipantRole) {
    if (role === DealRoomParticipantRole.BUYER_BROKER) return 'buyer';
    if (role === DealRoomParticipantRole.SELLER_BROKER) return 'seller';
    return 'common';
  }

  private async notifyBrokerAssignmentChanged(
    room: DealRoom,
    brokerId: string | undefined,
    role: DealRoomParticipantRole,
    action: 'invited' | 'removed',
    actorUserId: string,
    notes?: string,
  ) {
    if (!brokerId) return;

    const title =
      action === 'invited' ? 'Broker invite' : 'Broker assignment removed';
    const roleLabel = this.brokerRoleLabel(role);
    const message =
      action === 'invited'
        ? `You have been invited as ${roleLabel} for ${this.dealRoomCode(room)}.`
        : `Your ${roleLabel} assignment was removed from ${this.dealRoomCode(room)}.`;

    await this.publishDealRoomNotification(room, brokerId, {
      title,
      message,
      type:
        action === 'invited' ? NotificationType.INFO : NotificationType.WARNING,
      event:
        action === 'invited' ? 'broker_deal_invited' : 'broker_deal_removed',
      side: this.brokerRoleSide(role),
      metadata: {
        actorUserId,
        brokerRole: role,
        notes,
      },
    });
  }

  private async notifyBrokerCommissionPaymentUpdated(
    room: DealRoom,
    brokerId: Types.ObjectId | string | undefined,
    paymentStatus: BrokerCommissionPaymentStatus,
    side: 'buyer' | 'seller',
    actorUserId: string,
    notes?: string,
  ) {
    const label =
      paymentStatus === BrokerCommissionPaymentStatus.PAID
        ? 'paid'
        : paymentStatus === BrokerCommissionPaymentStatus.MANUAL_APPROVAL
          ? 'sent for manual review'
          : 'reset to pending';
    const event =
      paymentStatus === BrokerCommissionPaymentStatus.PAID
        ? 'broker_commission_paid'
        : paymentStatus === BrokerCommissionPaymentStatus.MANUAL_APPROVAL
          ? 'broker_commission_review'
          : 'broker_commission_pending';
    const commission =
      side === 'buyer'
        ? room.buyerBrokerCommission
        : room.sellerBrokerCommission;
    const amountLabel = this.formatInr(commission?.amount);
    const dealCode = this.dealRoomCode(room);
    const payerLabel = side === 'buyer' ? 'Buyer' : 'Seller';
    const title =
      paymentStatus === BrokerCommissionPaymentStatus.PAID
        ? 'Commission paid'
        : 'Commission updated';
    const type =
      paymentStatus === BrokerCommissionPaymentStatus.PAID
        ? NotificationType.SUCCESS
        : NotificationType.INFO;
    const brokerRecipientId =
      this.idString(brokerId) || this.idString(room.commonBrokerId);
    const recipients: Array<{
      id: Types.ObjectId | string;
      side?: string;
      role: 'buyer' | 'seller' | 'broker';
    }> = [];

    this.addNotificationRecipient(recipients, {
      id: brokerRecipientId,
      side,
      role: 'broker',
    });
    this.addNotificationRecipient(recipients, {
      id: room.buyerId,
      side: 'buyer',
      role: 'buyer',
    });
    this.addNotificationRecipient(recipients, {
      id: room.sellerId,
      side: 'seller',
      role: 'seller',
    });

    await Promise.all(
      recipients.map((recipient) => {
        const message =
          recipient.role === 'broker'
            ? `Your ${side}-side broker commission of ${amountLabel} was ${label} for ${dealCode}.`
            : this.idString(recipient.id) === actorUserId
              ? `You marked the ${side}-side broker commission of ${amountLabel} as ${label} for ${dealCode}.`
              : `${payerLabel} marked the ${side}-side broker commission of ${amountLabel} as ${label} for ${dealCode}.`;

        return this.publishDealRoomNotification(room, recipient.id, {
          title,
          message,
          type,
          event,
          side: recipient.side,
          metadata: {
            actorUserId,
            paymentStatus,
            commissionSide: side,
            brokerId: brokerRecipientId,
            commissionAmount: commission?.amount,
            commissionAmountLabel: amountLabel,
            notes,
          },
        });
      }),
    );
  }

  private async notifyBrokerCoordinationComplete(
    room: DealRoom,
    brokerUserId: string,
    brokerName: string,
    role: DealRoomParticipantRole,
    notes?: string,
  ) {
    const recipients = room.participants
      .filter((participant) => {
        const recipientId = this.idString(participant.userId);
        return (
          recipientId &&
          recipientId !== brokerUserId &&
          participant.status !== DealRoomParticipantStatus.REMOVED
        );
      })
      .map((participant) => ({
        id: participant.userId,
        side: this.sideForParticipantRole(participant.role),
      }));

    await Promise.all(
      recipients.map((recipient) =>
        this.publishDealRoomNotification(room, recipient.id, {
          title: 'Coordination complete',
          message: `${brokerName} completed ${this.brokerRoleLabel(role)} coordination for ${this.dealRoomCode(room)}.`,
          type: NotificationType.SUCCESS,
          event: 'broker_coordination_complete',
          side: recipient.side,
          metadata: {
            brokerId: brokerUserId,
            brokerName,
            brokerRole: role,
            notes,
          },
        }),
      ),
    );
  }

  private async notifyCheckpointUpdated(
    room: DealRoom,
    actorUserId: string,
    actorRole: DealRoomParticipantRole,
    item: { key: string; label?: string; status?: string },
  ) {
    const itemLabel = item.label || item.key;
    const actorSide = this.sideForParticipantRole(actorRole);
    const recipients = room.participants
      .filter((participant) => {
        const recipientId = this.idString(participant.userId);
        return (
          recipientId &&
          recipientId !== actorUserId &&
          participant.status !== DealRoomParticipantStatus.REMOVED
        );
      })
      .map((participant) => ({
        id: participant.userId,
        side: this.sideForParticipantRole(participant.role),
      }));

    await Promise.all(
      recipients.map((recipient) =>
        this.publishDealRoomNotification(room, recipient.id, {
          title: 'Checkpoint updated',
          message: `${itemLabel} was marked ${item.status} in ${this.dealRoomCode(room)}.`,
          type:
            item.status === CoordinationChecklistStatus.DONE
              ? NotificationType.SUCCESS
              : NotificationType.INFO,
          event: 'deal_checkpoint_updated',
          side: recipient.side,
          metadata: {
            itemKey: item.key,
            itemLabel,
            checkpointStatus: item.status,
            actorRole,
            actorSide,
          },
        }),
      ),
    );
  }

  private markDealCompleted(
    room: DealRoom,
    completedByUserId: string,
    completedByRole: DealRoomParticipantRole,
    message: string,
  ) {
    if (
      [DealRoomStatus.CANCELLED, DealRoomStatus.DISPUTED].includes(room.status)
    ) {
      throw new BadRequestException(
        'Cancelled or disputed deals cannot be marked completed',
      );
    }

    const wasCompleted = room.status === DealRoomStatus.COMPLETED;
    room.status = DealRoomStatus.COMPLETED;
    room.closedAt = room.closedAt ?? new Date();
    room.brokerCoordinationStatus =
      BrokerCoordinationStatus.COORDINATION_COMPLETE;

    const completedItem = room.coordinationChecklist?.find(
      (i) => i.key === 'deal_completed',
    );
    if (completedItem) {
      completedItem.status = CoordinationChecklistStatus.DONE;
      completedItem.updatedAt = new Date();
    }

    if (!wasCompleted) {
      this.pushSystemMessage(room, message, completedByUserId, completedByRole);
    }
  }

  private reopenDeal(
    room: DealRoom,
    reopenedByUserId: string,
    reopenedByRole: DealRoomParticipantRole,
  ) {
    room.status = DealRoomStatus.OPEN;
    room.set('closedAt', undefined);

    // Reset the deal_completed checklist item so it can be re-confirmed later.
    const completedItem = room.coordinationChecklist?.find(
      (i) => i.key === 'deal_completed',
    );
    if (completedItem) {
      completedItem.status = CoordinationChecklistStatus.PENDING;
      completedItem.updatedAt = new Date();
    }

    this.pushSystemMessage(
      room,
      'Buyer reopened the goods received checkpoint — deal is back in progress.',
      reopenedByUserId,
      reopenedByRole,
    );
  }

  private isBuyerDeliveryConfirmed(room: DealRoom) {
    return room.coordinationChecklist?.some(
      (item) =>
        item.key === 'delivery_confirmed' &&
        item.assigneeRole === CoordinationAssigneeRole.BUYER &&
        item.status === CoordinationChecklistStatus.DONE,
    );
  }

  private hasAcceptedBroker(room: DealRoom) {
    return !!room.buyerBrokerId || !!room.sellerBrokerId;
  }

  private brokerCommissionCompletionReady(room: DealRoom) {
    if (!this.hasAcceptedBroker(room)) {
      return false;
    }

    const buyerBroker = room.participants?.find(
      (p) => p.role === DealRoomParticipantRole.BUYER_BROKER,
    );
    const sellerBroker = room.participants?.find(
      (p) => p.role === DealRoomParticipantRole.SELLER_BROKER,
    );

    const buyerReady = room.buyerBrokerId
      ? getSideCompletion(room, 'buyer', buyerBroker?.status).status ===
        'completed'
      : true;
    const sellerReady = room.sellerBrokerId
      ? getSideCompletion(room, 'seller', sellerBroker?.status).status ===
        'completed'
      : true;

    return buyerReady && sellerReady;
  }

  private canCompleteDeal(room: DealRoom) {
    return this.isBuyerDeliveryConfirmed(room);
  }

  private completeDealIfReady(
    room: DealRoom,
    completedByUserId: string,
    completedByRole: DealRoomParticipantRole,
    message: string,
  ) {
    if (room.status === DealRoomStatus.COMPLETED) return;
    if (!this.canCompleteDeal(room)) return;
    this.markDealCompleted(room, completedByUserId, completedByRole, message);
  }

  getBrokerSideForUser(room: DealRoom, brokerUserId: string) {
    if (
      room.buyerBrokerId?.toString() === brokerUserId ||
      room.invitedBuyerBrokerId?.toString() === brokerUserId
    ) {
      return 'buyer_broker' as const;
    }
    if (
      room.sellerBrokerId?.toString() === brokerUserId ||
      room.invitedSellerBrokerId?.toString() === brokerUserId
    ) {
      return 'seller_broker' as const;
    }
    if (
      room.commonBrokerId?.toString() === brokerUserId ||
      room.invitedCommonBrokerId?.toString() === brokerUserId
    ) {
      return 'common_broker' as const;
    }
    return null;
  }

  private getBrokerParticipant(room: DealRoom, brokerUserId: string) {
    return room.participants.find((p) => p.userId.toString() === brokerUserId);
  }

  private getParticipantRole(room: DealRoom, userId: string) {
    const participant = room.participants.find(
      (p) =>
        p.userId.toString() === userId &&
        p.status !== DealRoomParticipantStatus.REMOVED,
    );
    return participant?.role;
  }

  private assertBuyerOrSeller(room: DealRoom, userId: string) {
    if (
      room.buyerId.toString() !== userId &&
      room.sellerId.toString() !== userId
    ) {
      throw new ForbiddenException(
        'Only buyer or seller can perform this action',
      );
    }
  }

  private async findRoomForUser(id: string, userId: string) {
    const room = await this.dealRoomModel.findById(id).exec();
    if (!room) throw new NotFoundException('Deal room not found');
    this.assertParticipant(room, userId);
    return room;
  }

  private ensureCoordinationChecklistDefaults(room: DealRoom) {
    const merged = mergeChecklistPreservingProgress(
      room.coordinationChecklist,
      buildCoordinationChecklist(room.assignmentMode),
    );
    const before = JSON.stringify(room.coordinationChecklist ?? []);
    const after = JSON.stringify(merged);
    if (before === after) {
      return false;
    }
    room.coordinationChecklist = merged;
    return true;
  }

  private roomQueryForRole(
    userId: string,
    role: 'buyer' | 'seller' | 'broker',
    query: DealRoomQueryDto,
  ) {
    const filter: Record<string, unknown> = {};
    if (role === 'buyer') filter.buyerId = new Types.ObjectId(userId);
    if (role === 'seller') filter.sellerId = new Types.ObjectId(userId);
    if (role === 'broker') {
      const oid = new Types.ObjectId(userId);
      filter.$or = [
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
      ];
    }
    if (query.status) filter.status = query.status;
    if (query.symbol) filter.symbol = query.symbol;
    if (query.tradeId) filter.tradeId = new Types.ObjectId(query.tradeId);
    return filter;
  }

  async create(userId: string, dto: CreateDealRoomDto) {
    this.validateAssignmentMode(dto.assignmentMode, dto);
    await Promise.all([
      this.assertActiveBroker(dto.buyerBrokerId),
      this.assertActiveBroker(dto.sellerBrokerId),
      this.assertActiveBroker(dto.commonBrokerId),
    ]);

    const { trade, buyOrder, sellOrder } = await this.getTradeContext(dto);
    const buyerId = this.inferBuyerId(dto, buyOrder);
    const sellerId = this.inferSellerId(dto, sellOrder);

    if (!buyerId || !sellerId) {
      throw new BadRequestException(
        'buyerId and sellerId are required when they cannot be inferred from trade/orders',
      );
    }

    if (userId !== buyerId && userId !== sellerId) {
      throw new ForbiddenException(
        'Only the buyer or seller can create this deal room',
      );
    }

    const room = await this.dealRoomModel.create({
      tradeId: this.toObjectId(dto.tradeId ?? trade?._id?.toString()),
      buyOrderId: this.toObjectId(dto.buyOrderId ?? buyOrder?._id?.toString()),
      sellOrderId: this.toObjectId(
        dto.sellOrderId ?? sellOrder?._id?.toString(),
      ),
      productId: this.toObjectId(
        dto.productId ??
          trade?.productId?.toString() ??
          buyOrder?.productId?.toString(),
      ),
      productListingId: this.toObjectId(
        dto.productListingId ??
          trade?.productListingId?.toString() ??
          sellOrder?.productListingId?.toString(),
      ),
      symbol:
        dto.symbol ?? trade?.symbol ?? buyOrder?.symbol ?? sellOrder?.symbol,
      skuId: dto.skuId ?? trade?.skuId ?? buyOrder?.skuId ?? sellOrder?.skuId,
      quantity: dto.quantity ?? trade?.quantity,
      price: dto.price ?? trade?.price,
      buyerId: new Types.ObjectId(buyerId),
      sellerId: new Types.ObjectId(sellerId),
      invitedBuyerBrokerId: this.toObjectId(dto.buyerBrokerId),
      invitedSellerBrokerId: this.toObjectId(dto.sellerBrokerId),
      invitedCommonBrokerId: this.toObjectId(dto.commonBrokerId),
      assignmentMode: dto.assignmentMode,
      participants: this.participantPayload(buyerId, sellerId, dto),
      commission: dto.commission ?? {},
      coordinationChecklist: buildCoordinationChecklist(dto.assignmentMode),
      responsibilities: dto.responsibilities ?? [],
      title: dto.title,
      notes: dto.notes,
      createdBy: new Types.ObjectId(userId),
    });

    if (dto.buyerBrokerId) {
      this.recordBrokerAssignmentHistory(room, {
        brokerId: dto.buyerBrokerId,
        side: DealRoomBrokerSide.BUYER,
        assignedBy: userId,
        assignedFromOrderId: buyOrder?._id?.toString(),
      });
    }
    if (dto.sellerBrokerId) {
      this.recordBrokerAssignmentHistory(room, {
        brokerId: dto.sellerBrokerId,
        side: DealRoomBrokerSide.SELLER,
        assignedBy: userId,
        assignedFromOrderId: sellOrder?._id?.toString(),
      });
    }
    if (dto.commonBrokerId) {
      this.recordBrokerAssignmentHistory(room, {
        brokerId: dto.commonBrokerId,
        side: DealRoomBrokerSide.COMMON,
        assignedBy: userId,
      });
    }
    await room.save();

    return this.findOne(room._id.toString(), userId);
  }

  /**
   * Creates a deal room when a trade is matched, pulling brokers from each order.
   */
  async createFromMatchedTrade(params: {
    tradeId: string;
    buyOrderId: string;
    sellOrderId: string;
    buyerId: string;
    sellerId: string;
    productId?: string;
    productListingId?: string;
    symbol?: string;
    skuId?: string;
    quantity: number;
    price: number;
    buyerBrokerId?: string;
    sellerBrokerId?: string;
  }) {
    const [buyOrder, sellOrder] = await Promise.all([
      this.orderModel.findById(params.buyOrderId).exec(),
      this.orderModel.findById(params.sellOrderId).exec(),
    ]);
    const requestedBuyerBrokerId =
      params.buyerBrokerId ?? this.brokerIdFromOrderDoc(buyOrder);
    const requestedSellerBrokerId =
      params.sellerBrokerId ?? this.brokerIdFromOrderDoc(sellOrder);

    const existing = await this.dealRoomModel
      .findOne({ tradeId: new Types.ObjectId(params.tradeId) })
      .exec();
    if (existing) {
      const needsBrokerSync =
        (requestedBuyerBrokerId &&
          existing.invitedBuyerBrokerId?.toString() !==
            requestedBuyerBrokerId &&
          existing.buyerBrokerId?.toString() !== requestedBuyerBrokerId &&
          existing.invitedCommonBrokerId?.toString() !==
            requestedBuyerBrokerId &&
          existing.commonBrokerId?.toString() !== requestedBuyerBrokerId) ||
        (requestedSellerBrokerId &&
          existing.invitedSellerBrokerId?.toString() !==
            requestedSellerBrokerId &&
          existing.sellerBrokerId?.toString() !== requestedSellerBrokerId &&
          existing.invitedCommonBrokerId?.toString() !==
            requestedSellerBrokerId &&
          existing.commonBrokerId?.toString() !== requestedSellerBrokerId);
      if (needsBrokerSync) {
        await this.syncDealRoomBrokersFromOrder(params.buyOrderId);
        await this.syncDealRoomBrokersFromOrder(params.sellOrderId);
      }
      return existing;
    }

    const commonBrokerId =
      requestedBuyerBrokerId &&
      requestedSellerBrokerId &&
      requestedBuyerBrokerId === requestedSellerBrokerId
        ? requestedBuyerBrokerId
        : undefined;
    const buyerBrokerId = commonBrokerId ? undefined : requestedBuyerBrokerId;
    const sellerBrokerId = commonBrokerId ? undefined : requestedSellerBrokerId;
    const effectiveAssignmentMode = this.inferAssignmentMode(
      buyerBrokerId,
      sellerBrokerId,
      commonBrokerId,
    );

    await Promise.all([
      this.assertActiveBroker(requestedBuyerBrokerId),
      this.assertActiveBroker(requestedSellerBrokerId),
    ]);

    const brokerPayload = {
      buyerBrokerId,
      sellerBrokerId,
      commonBrokerId,
    };

    this.validateAssignmentMode(effectiveAssignmentMode, brokerPayload);

    const buyerId = params.buyerId;
    const sellerId = params.sellerId;

    const room = await this.dealRoomModel.create({
      tradeId: new Types.ObjectId(params.tradeId),
      buyOrderId: new Types.ObjectId(params.buyOrderId),
      sellOrderId: new Types.ObjectId(params.sellOrderId),
      productId: this.toObjectId(params.productId),
      productListingId: this.toObjectId(params.productListingId),
      symbol: params.symbol,
      skuId: params.skuId,
      quantity: params.quantity,
      price: params.price,
      buyerId: new Types.ObjectId(buyerId),
      sellerId: new Types.ObjectId(sellerId),
      invitedBuyerBrokerId: this.toObjectId(buyerBrokerId),
      invitedSellerBrokerId: this.toObjectId(sellerBrokerId),
      invitedCommonBrokerId: this.toObjectId(commonBrokerId),
      assignmentMode: effectiveAssignmentMode,
      participants: this.participantPayload(buyerId, sellerId, brokerPayload),
      commission: {},
      dealCode: buildDealCode(params.tradeId),
      coordinationChecklist: buildCoordinationChecklist(
        effectiveAssignmentMode,
      ),
      responsibilities: [],
      title: params.symbol
        ? `Trade - ${params.symbol}`
        : 'Matched trade deal room',
      createdBy: new Types.ObjectId(buyerId),
    });

    if (commonBrokerId) {
      this.recordBrokerAssignmentHistory(room, {
        brokerId: commonBrokerId,
        side: DealRoomBrokerSide.COMMON,
      });
    }
    if (buyerBrokerId) {
      this.recordBrokerAssignmentHistory(room, {
        brokerId: buyerBrokerId,
        side: DealRoomBrokerSide.BUYER,
        assignedFromOrderId: params.buyOrderId,
      });
    }
    if (sellerBrokerId) {
      this.recordBrokerAssignmentHistory(room, {
        brokerId: sellerBrokerId,
        side: DealRoomBrokerSide.SELLER,
        assignedFromOrderId: params.sellOrderId,
      });
    }

    this.syncBrokerCoordinationStatus(room);
    this.pushSystemMessage(
      room,
      'Orderbook matched buyer and seller.',
      buyerId,
      DealRoomParticipantRole.BUYER,
    );
    if (commonBrokerId) {
      const broker = await this.userModel
        .findById(commonBrokerId)
        .select('fullName name')
        .lean()
        .exec();
      const name = broker?.fullName || broker?.name || 'Broker';
      this.pushSystemMessage(
        room,
        `${name} was invited as common broker (pending acceptance).`,
        commonBrokerId,
        DealRoomParticipantRole.COMMON_BROKER,
      );
    }
    if (sellerBrokerId) {
      const broker = await this.userModel
        .findById(sellerBrokerId)
        .select('fullName name')
        .lean()
        .exec();
      const name = broker?.fullName || broker?.name || 'Broker';
      this.pushSystemMessage(
        room,
        `${name} was invited as seller-side broker (pending acceptance).`,
        sellerBrokerId,
        DealRoomParticipantRole.SELLER_BROKER,
      );
    }
    if (buyerBrokerId) {
      const broker = await this.userModel
        .findById(buyerBrokerId)
        .select('fullName name')
        .lean()
        .exec();
      const name = broker?.fullName || broker?.name || 'Broker';
      this.pushSystemMessage(
        room,
        `${name} was invited as buyer-side broker (pending acceptance).`,
        buyerBrokerId,
        DealRoomParticipantRole.BUYER_BROKER,
      );
    }
    await room.save();
    await this.syncDealRoomBrokersFromOrder(params.buyOrderId);
    await this.syncDealRoomBrokersFromOrder(params.sellOrderId);
    return (await this.dealRoomModel.findById(room._id).exec()) ?? room;
  }

  async listForRole(
    userId: string,
    role: 'buyer' | 'seller' | 'broker',
    query: DealRoomQueryDto,
  ) {
    await this.expireStaleBrokerInvitesForRole(userId, role);
    const filter = this.roomQueryForRole(userId, role, query);
    await this.syncDealRoomsForView(filter);
    const data = await this.dealRoomModel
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
      .populate('invitedCommonBrokerId', USER_SELECT)
      .populate('commonBrokerId', USER_SELECT)
      .populate('participants.userId', USER_SELECT)
      .populate('brokerAssignmentHistory.brokerId', USER_SELECT)
      .populate({
        path: 'productId',
        select: 'name category packagingUnit commodity',
        populate: [
          { path: 'commodity', select: 'name' },
          { path: 'packagingUnit', select: 'name defaultQuantity type value' },
        ],
      })
      .populate({
        path: 'productId',
        populate: {
          path: 'packagingUnit',
          select: 'name defaultQuantity type value',
        },
      })
      .sort({ createdAt: -1 })
      .lean()
      .exec();

    return {
      success: true,
      data: data.map((room) =>
        this.enrichDealRoomView(room as unknown as DealRoom),
      ),
    };
  }

  async listForAdmin({
    page = 1,
    limit = 20,
    search = '',
    status = '',
  }: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
  }) {
    const safePage = Math.max(1, Number(page || 1));
    const safeLimit = Math.min(Math.max(1, Number(limit || 20)), 1000);
    const skip = (safePage - 1) * safeLimit;
    const term = String(search || '').trim();
    const escapedTerm = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const filter: Record<string, any> = {};

    if (status && Object.values(DealRoomStatus).includes(status as DealRoomStatus)) {
      filter.status = status;
    }

    if (term) {
      const regex = { $regex: escapedTerm, $options: 'i' };
      const [matchedUsers, matchedProducts] = await Promise.all([
        this.userModel
          .find({
            $or: [
              { name: regex },
              { fullName: regex },
              { email: regex },
              { phone: regex },
              { companyName: regex },
            ],
          })
          .select('_id')
          .limit(50)
          .lean()
          .exec(),
        this.productModel
          .find({ name: regex })
          .select('_id')
          .limit(50)
          .lean()
          .exec(),
      ]);
      const userIds = matchedUsers.map((user) => user._id);
      const productIds = matchedProducts.map((product) => product._id);
      const objectId = Types.ObjectId.isValid(term)
        ? new Types.ObjectId(term)
        : undefined;

      filter.$or = [
        { dealCode: regex },
        { title: regex },
        { symbol: regex },
        { skuId: regex },
        { notes: regex },
        ...(objectId
          ? [
              { _id: objectId },
              { tradeId: objectId },
              { buyOrderId: objectId },
              { sellOrderId: objectId },
            ]
          : []),
        ...(userIds.length
          ? [
              { buyerId: { $in: userIds } },
              { sellerId: { $in: userIds } },
              { buyerBrokerId: { $in: userIds } },
              { sellerBrokerId: { $in: userIds } },
              { commonBrokerId: { $in: userIds } },
              { invitedBuyerBrokerId: { $in: userIds } },
              { invitedSellerBrokerId: { $in: userIds } },
              { invitedCommonBrokerId: { $in: userIds } },
              { 'participants.userId': { $in: userIds } },
            ]
          : []),
        ...(productIds.length ? [{ productId: { $in: productIds } }] : []),
      ];
    }

    const [rooms, total] = await Promise.all([
      this.dealRoomModel
        .find(filter)
        .select(
          'tradeId buyOrderId sellOrderId productId symbol skuId quantity price buyerId sellerId buyerBrokerId sellerBrokerId invitedBuyerBrokerId invitedSellerBrokerId invitedCommonBrokerId commonBrokerId assignmentMode status participants commission dealCode brokerCoordinationStatus buyerBrokerCommission sellerBrokerCommission coordinationChecklist title closedAt createdAt updatedAt',
        )
        .populate('tradeId', 'symbol price quantity buyOrderId sellOrderId')
        .populate('buyOrderId', 'retained dispatched status side symbol skuId')
        .populate('sellOrderId', 'retained dispatched status side symbol skuId')
        .populate('buyerId', USER_SELECT)
        .populate('sellerId', USER_SELECT)
        .populate('buyerBrokerId', USER_SELECT)
        .populate('sellerBrokerId', USER_SELECT)
        .populate('invitedBuyerBrokerId', USER_SELECT)
        .populate('invitedSellerBrokerId', USER_SELECT)
        .populate('invitedCommonBrokerId', USER_SELECT)
        .populate('commonBrokerId', USER_SELECT)
        .populate({
          path: 'productId',
          select:
            'name category commodity qualityType packagingUnit lowestTradeableUnit',
          populate: [
            { path: 'commodity', select: 'name' },
            {
              path: 'category',
              select: 'name defaultQuantity type value',
            },
            {
              path: 'qualityType',
              select: 'name defaultQuantity type value',
            },
            {
              path: 'packagingUnit',
              select: 'name defaultQuantity type value',
            },
          ],
        })
        .sort({ updatedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean()
        .exec(),
      this.dealRoomModel.countDocuments(filter).exec(),
    ]);

    return {
      success: true,
      data: rooms.map((room) =>
        this.enrichDealRoomView(room as unknown as DealRoom),
      ),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.ceil(total / safeLimit),
      },
    };
  }

  async findOne(id: string, userId: string) {
    const initialRoom = await this.findRoomForUser(id, userId);
    await this.syncDealRoomBrokersFromRoomOrders(initialRoom);
    const room = await this.findRoomForUser(id, userId);
    if (this.ensureCoordinationChecklistDefaults(room)) {
      syncAllCommissionTriggers(room);
      this.syncBrokerCoordinationStatus(room);
      await room.save();
    }
    const populated = await room.populate([
      {
        path: 'tradeId',
        select: 'symbol price quantity buyOrderId sellOrderId',
      },
      {
        path: 'buyOrderId',
        select: 'retained dispatched status side symbol skuId',
      },
      {
        path: 'sellOrderId',
        select: 'retained dispatched status side symbol skuId',
      },
      { path: 'buyerId', select: USER_SELECT },
      { path: 'sellerId', select: USER_SELECT },
      { path: 'buyerBrokerId', select: USER_SELECT },
      { path: 'sellerBrokerId', select: USER_SELECT },
      { path: 'invitedBuyerBrokerId', select: USER_SELECT },
      { path: 'invitedSellerBrokerId', select: USER_SELECT },
      { path: 'invitedCommonBrokerId', select: USER_SELECT },
      { path: 'commonBrokerId', select: USER_SELECT },
      { path: 'participants.userId', select: USER_SELECT },
      { path: 'brokerAssignmentHistory.brokerId', select: USER_SELECT },
      {
        path: 'productId',
        select: 'name category packagingUnit commodity',
        populate: [
          { path: 'commodity', select: 'name' },
          {
            path: 'packagingUnit',
            select: 'name defaultQuantity type value',
          },
        ],
      },
      { path: 'productListingId' },
    ]);
    return { success: true, data: this.enrichDealRoomView(populated) };
  }

  /** Buyer/seller/broker completion state for UI (per-side). */
  enrichDealRoomView(room: DealRoom) {
    const doc =
      typeof room.toObject === 'function' ? room.toObject() : { ...room };
    const buyerBroker = room.participants?.find(
      (p) => p.role === DealRoomParticipantRole.BUYER_BROKER,
    );
    const sellerBroker = room.participants?.find(
      (p) => p.role === DealRoomParticipantRole.SELLER_BROKER,
    );
    return {
      ...doc,
      coordinationChecklist: (doc.coordinationChecklist ?? [])
        .filter((item) => item.key !== 'deal_completed')
        .map((item) => ({
          ...item,
          label: resolveChecklistDisplayLabel(room, item.key, item.label),
          assigneeLabel:
            resolveChecklistAssigneeLabel(item.key) ?? item.assigneeLabel,
        })),
      buyerSideCompletion: getSideCompletion(
        room,
        'buyer',
        buyerBroker?.status,
      ),
      sellerSideCompletion: getSideCompletion(
        room,
        'seller',
        sellerBroker?.status,
      ),
    };
  }

  async assignBrokers(
    userId: string,
    id: string,
    dto: AssignDealRoomBrokersDto,
  ) {
    const room = await this.findRoomForUser(id, userId);
    this.assertBuyerOrSeller(room, userId);

    const nextAssignmentMode = dto.assignmentMode ?? room.assignmentMode;
    const nextBrokerIds = {
      buyerBrokerId:
        dto.buyerBrokerId ??
        room.invitedBuyerBrokerId?.toString() ??
        room.buyerBrokerId?.toString(),
      sellerBrokerId:
        dto.sellerBrokerId ??
        room.invitedSellerBrokerId?.toString() ??
        room.sellerBrokerId?.toString(),
      commonBrokerId:
        dto.commonBrokerId ??
        room.invitedCommonBrokerId?.toString() ??
        room.commonBrokerId?.toString(),
    };

    this.validateAssignmentMode(nextAssignmentMode, nextBrokerIds);
    await Promise.all([
      this.assertActiveBroker(dto.buyerBrokerId),
      this.assertActiveBroker(dto.sellerBrokerId),
      this.assertActiveBroker(dto.commonBrokerId),
    ]);

    const previousBuyerBrokerId =
      room.invitedBuyerBrokerId?.toString() ?? room.buyerBrokerId?.toString();
    const previousSellerBrokerId =
      room.invitedSellerBrokerId?.toString() ?? room.sellerBrokerId?.toString();
    const previousCommonBrokerId =
      room.invitedCommonBrokerId?.toString() ?? room.commonBrokerId?.toString();

    if (dto.buyerBrokerId !== undefined) {
      if (dto.buyerBrokerId) {
        await this.assertActiveBroker(dto.buyerBrokerId);
        room.invitedBuyerBrokerId = new Types.ObjectId(dto.buyerBrokerId);
        if (
          room.buyerBrokerId &&
          room.buyerBrokerId.toString() !== dto.buyerBrokerId
        ) {
          room.buyerBrokerId = undefined;
          room.buyerBrokerCommission = undefined;
        }
      } else {
        room.set('invitedBuyerBrokerId', undefined);
        room.set('buyerBrokerId', undefined);
        room.buyerBrokerCommission = undefined;
      }
    }

    if (dto.sellerBrokerId !== undefined) {
      if (dto.sellerBrokerId) {
        await this.assertActiveBroker(dto.sellerBrokerId);
        room.invitedSellerBrokerId = new Types.ObjectId(dto.sellerBrokerId);
        if (
          room.sellerBrokerId &&
          room.sellerBrokerId.toString() !== dto.sellerBrokerId
        ) {
          room.sellerBrokerId = undefined;
          room.sellerBrokerCommission = undefined;
        }
      } else {
        room.set('invitedSellerBrokerId', undefined);
        room.set('sellerBrokerId', undefined);
        room.sellerBrokerCommission = undefined;
      }
    }

    if (dto.commonBrokerId !== undefined) {
      if (dto.commonBrokerId) {
        room.invitedCommonBrokerId = new Types.ObjectId(dto.commonBrokerId);
        if (
          room.commonBrokerId &&
          room.commonBrokerId.toString() !== dto.commonBrokerId
        ) {
          room.commonBrokerId = undefined;
        }
      } else {
        room.set('invitedCommonBrokerId', undefined);
        room.set('commonBrokerId', undefined);
      }
    }

    if (dto.buyerBrokerId !== undefined) {
      if (dto.buyerBrokerId) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: dto.buyerBrokerId,
          side: DealRoomBrokerSide.BUYER,
          assignedBy: userId,
          assignedFromOrderId: room.buyOrderId?.toString(),
        });
      }
      if (
        previousBuyerBrokerId &&
        previousBuyerBrokerId !== dto.buyerBrokerId
      ) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: previousBuyerBrokerId,
          side: DealRoomBrokerSide.BUYER,
          status: DealRoomParticipantStatus.REMOVED,
          assignedBy: userId,
          notes: dto.buyerBrokerId
            ? 'Buyer-side broker was replaced.'
            : 'Buyer-side broker was removed.',
        });
      }
    }

    if (dto.sellerBrokerId !== undefined) {
      if (dto.sellerBrokerId) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: dto.sellerBrokerId,
          side: DealRoomBrokerSide.SELLER,
          assignedBy: userId,
          assignedFromOrderId: room.sellOrderId?.toString(),
        });
      }
      if (
        previousSellerBrokerId &&
        previousSellerBrokerId !== dto.sellerBrokerId
      ) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: previousSellerBrokerId,
          side: DealRoomBrokerSide.SELLER,
          status: DealRoomParticipantStatus.REMOVED,
          assignedBy: userId,
          notes: dto.sellerBrokerId
            ? 'Seller-side broker was replaced.'
            : 'Seller-side broker was removed.',
        });
      }
    }

    if (dto.commonBrokerId !== undefined) {
      if (dto.commonBrokerId) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: dto.commonBrokerId,
          side: DealRoomBrokerSide.COMMON,
          assignedBy: userId,
        });
      }
      if (
        previousCommonBrokerId &&
        previousCommonBrokerId !== dto.commonBrokerId
      ) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: previousCommonBrokerId,
          side: DealRoomBrokerSide.COMMON,
          status: DealRoomParticipantStatus.REMOVED,
          assignedBy: userId,
          notes: dto.commonBrokerId
            ? 'Common broker was replaced.'
            : 'Common broker was removed.',
        });
      }
    }

    // If the same broker now sits on both sides, merge the assignment into a
    // common-broker mandate instead of two separate side invites.
    let effBuyer =
      room.buyerBrokerId?.toString() ?? room.invitedBuyerBrokerId?.toString();
    let effSeller =
      room.sellerBrokerId?.toString() ?? room.invitedSellerBrokerId?.toString();
    let effCommon =
      room.commonBrokerId?.toString() ?? room.invitedCommonBrokerId?.toString();

    if (!effCommon && effBuyer && effSeller && effBuyer === effSeller) {
      const sameBrokerId = effBuyer;
      const buyerAccepted = room.buyerBrokerId?.toString() === sameBrokerId;
      const sellerAccepted = room.sellerBrokerId?.toString() === sameBrokerId;
      const tradeValue = (room.price ?? 0) * (room.quantity ?? 0);

      if (buyerAccepted && sellerAccepted) {
        room.commonBrokerId = new Types.ObjectId(sameBrokerId);
        room.set('buyerBrokerId', undefined);
        room.set('sellerBrokerId', undefined);
        room.set('invitedBuyerBrokerId', undefined);
        room.set('invitedSellerBrokerId', undefined);
        room.buyerBrokerCommission = await this.commissionForBroker(
          sameBrokerId,
          tradeValue,
          room.buyerBrokerCommission,
        );
        room.sellerBrokerCommission = await this.commissionForBroker(
          sameBrokerId,
          tradeValue,
          room.sellerBrokerCommission,
        );
        this.recordBrokerAssignmentHistory(room, {
          brokerId: sameBrokerId,
          side: DealRoomBrokerSide.COMMON,
          status: DealRoomParticipantStatus.ACCEPTED,
          assignedBy: userId,
          respondedAt: new Date(),
          notes: 'Broker holds both sides — merged into common mandate.',
        });
        effCommon = sameBrokerId;
        effBuyer = undefined;
        effSeller = undefined;
      } else if (!buyerAccepted && !sellerAccepted) {
        room.invitedCommonBrokerId = new Types.ObjectId(sameBrokerId);
        room.set('invitedBuyerBrokerId', undefined);
        room.set('invitedSellerBrokerId', undefined);
        this.recordBrokerAssignmentHistory(room, {
          brokerId: sameBrokerId,
          side: DealRoomBrokerSide.COMMON,
          assignedBy: userId,
        });
        effCommon = sameBrokerId;
        effBuyer = undefined;
        effSeller = undefined;
      }
      // If exactly one side is already accepted, keep per-side fields so the
      // accepted mandate stays visible while the other side invite is pending.
    }

    room.assignmentMode = this.inferAssignmentMode(
      effBuyer,
      effSeller,
      effCommon,
    );
    room.coordinationChecklist = mergeChecklistPreservingProgress(
      room.coordinationChecklist,
      buildCoordinationChecklist(room.assignmentMode),
    );

    const freshParticipants = this.participantPayload(
      room.buyerId.toString(),
      room.sellerId.toString(),
      {
        buyerBrokerId: effBuyer,
        sellerBrokerId: effSeller,
        commonBrokerId: effCommon,
      },
    );

    const reInvitedIds = new Set(
      [dto.buyerBrokerId, dto.sellerBrokerId, dto.commonBrokerId].filter(
        Boolean,
      ) as string[],
    );

    const oldParticipantMap = new Map(
      room.participants.map((p) => [`${p.role}:${p.userId.toString()}`, p]),
    );
    for (const participant of freshParticipants) {
      const old = oldParticipantMap.get(
        `${participant.role}:${participant.userId.toString()}`,
      );
      if (old) {
        participant.status = old.status;
        participant.respondedAt = old.respondedAt;
        if (old.notes !== undefined) {
          (participant as { notes?: string }).notes = old.notes;
        }
        // A previously-rejected broker who is explicitly re-assigned gets a
        // fresh invite instead of staying stuck in the rejected state.
        if (
          old.status === DealRoomParticipantStatus.REJECTED &&
          this.isBrokerRole(participant.role) &&
          reInvitedIds.has(participant.userId.toString())
        ) {
          participant.status = DealRoomParticipantStatus.INVITED;
          participant.respondedAt = undefined;
          (participant as { notes?: string }).notes = undefined;
        }
      }
    }
    room.participants = freshParticipants;

    if (dto.notes) {
      room.messages.push({
        senderId: new Types.ObjectId(userId),
        senderRole: this.getParticipantRole(room, userId)!,
        type: DealRoomMessageType.SYSTEM,
        message: dto.notes,
        createdAt: new Date(),
      });
    }

    await room.save();

    await Promise.all([
      dto.buyerBrokerId !== undefined &&
      dto.buyerBrokerId &&
      previousBuyerBrokerId !== dto.buyerBrokerId
        ? this.notifyBrokerAssignmentChanged(
            room,
            dto.buyerBrokerId,
            DealRoomParticipantRole.BUYER_BROKER,
            'invited',
            userId,
            dto.notes,
          )
        : Promise.resolve(),
      dto.buyerBrokerId !== undefined &&
      previousBuyerBrokerId &&
      previousBuyerBrokerId !== dto.buyerBrokerId
        ? this.notifyBrokerAssignmentChanged(
            room,
            previousBuyerBrokerId,
            DealRoomParticipantRole.BUYER_BROKER,
            'removed',
            userId,
            dto.notes,
          )
        : Promise.resolve(),
      dto.sellerBrokerId !== undefined &&
      dto.sellerBrokerId &&
      previousSellerBrokerId !== dto.sellerBrokerId
        ? this.notifyBrokerAssignmentChanged(
            room,
            dto.sellerBrokerId,
            DealRoomParticipantRole.SELLER_BROKER,
            'invited',
            userId,
            dto.notes,
          )
        : Promise.resolve(),
      dto.sellerBrokerId !== undefined &&
      previousSellerBrokerId &&
      previousSellerBrokerId !== dto.sellerBrokerId
        ? this.notifyBrokerAssignmentChanged(
            room,
            previousSellerBrokerId,
            DealRoomParticipantRole.SELLER_BROKER,
            'removed',
            userId,
            dto.notes,
          )
        : Promise.resolve(),
      dto.commonBrokerId !== undefined &&
      dto.commonBrokerId &&
      previousCommonBrokerId !== dto.commonBrokerId
        ? this.notifyBrokerAssignmentChanged(
            room,
            dto.commonBrokerId,
            DealRoomParticipantRole.COMMON_BROKER,
            'invited',
            userId,
            dto.notes,
          )
        : Promise.resolve(),
      dto.commonBrokerId !== undefined &&
      previousCommonBrokerId &&
      previousCommonBrokerId !== dto.commonBrokerId
        ? this.notifyBrokerAssignmentChanged(
            room,
            previousCommonBrokerId,
            DealRoomParticipantRole.COMMON_BROKER,
            'removed',
            userId,
            dto.notes,
          )
        : Promise.resolve(),
    ]);

    return this.findOne(id, userId);
  }

  async updateCommission(
    userId: string,
    id: string,
    dto: DealRoomCommissionDto,
  ) {
    const room = await this.findRoomForUser(id, userId);
    this.assertBuyerOrSeller(room, userId);
    room.commission = { ...room.commission, ...dto };
    await room.save();
    return this.findOne(id, userId);
  }

  async updateStatus(userId: string, id: string, dto: UpdateDealRoomStatusDto) {
    const room = await this.findRoomForUser(id, userId);
    this.assertBuyerOrSeller(room, userId);

    if (
      dto.status === DealRoomStatus.COMPLETED &&
      !this.canCompleteDeal(room)
    ) {
      throw new BadRequestException(
        this.hasAcceptedBroker(room)
          ? 'Broker commission must be settled before this deal can be completed'
          : 'Buyer must confirm delivery before this deal can be completed',
      );
    }

    room.status = dto.status;
    if (dto.status === DealRoomStatus.AGREED) {
      room.agreementAcceptedAt = new Date();
    }
    if (
      [DealRoomStatus.COMPLETED, DealRoomStatus.CANCELLED].includes(dto.status)
    ) {
      room.closedAt = new Date();
    }
    if (dto.notes) {
      room.messages.push({
        senderId: new Types.ObjectId(userId),
        senderRole: this.getParticipantRole(room, userId)!,
        type: DealRoomMessageType.SYSTEM,
        message: dto.notes,
        createdAt: new Date(),
      });
    }

    await room.save();
    return this.findOne(id, userId);
  }

  async respondToInvite(
    userId: string,
    id: string,
    dto: RespondToDealRoomInviteDto,
  ) {
    const room = await this.dealRoomModel.findById(id).exec();
    if (!room) throw new NotFoundException('Deal room not found');

    const brokerEntries = room.participants.filter(
      (p) => p.userId.toString() === userId && this.isBrokerRole(p.role),
    );
    if (!brokerEntries.length) {
      throw new ForbiddenException(
        'Only an invited broker can accept or reject this deal',
      );
    }
    const invitedEntries = brokerEntries.filter(
      (p) => p.status === DealRoomParticipantStatus.INVITED,
    );
    if (!invitedEntries.length) {
      throw new BadRequestException(
        'This deal assignment has already been accepted or rejected',
      );
    }
    if (
      ![
        DealRoomParticipantStatus.ACCEPTED,
        DealRoomParticipantStatus.REJECTED,
      ].includes(dto.status)
    ) {
      throw new BadRequestException(
        'Invite status must be accepted or rejected',
      );
    }

    const tradeValue = (room.price ?? 0) * (room.quantity ?? 0);
    const broker = await this.userModel
      .findById(userId)
      .select('fullName name')
      .lean()
      .exec();
    const name = broker?.fullName || broker?.name || 'Broker';

    const commonInvite = invitedEntries.find(
      (p) => p.role === DealRoomParticipantRole.COMMON_BROKER,
    );
    const requestedSide =
      dto.side && dto.side !== 'both' ? dto.side : undefined;
    const respondedRoles: DealRoomParticipantRole[] = [];

    if (
      dto.status === DealRoomParticipantStatus.ACCEPTED &&
      commonInvite &&
      requestedSide
    ) {
      // Accept only one side of a common-broker invite. The broker becomes
      // that side's broker; the other side stays invited so they can accept
      // (becoming common) or reject it later.
      const acceptedRole =
        requestedSide === 'buyer'
          ? DealRoomParticipantRole.BUYER_BROKER
          : DealRoomParticipantRole.SELLER_BROKER;
      const pendingRole =
        requestedSide === 'buyer'
          ? DealRoomParticipantRole.SELLER_BROKER
          : DealRoomParticipantRole.BUYER_BROKER;
      const respondedAt = new Date();

      room.set('invitedCommonBrokerId', undefined);
      room.set('commonBrokerId', undefined);
      if (requestedSide === 'buyer') {
        room.buyerBrokerId = new Types.ObjectId(userId);
        room.set('invitedBuyerBrokerId', undefined);
        room.buyerBrokerCommission = await this.commissionForBroker(
          userId,
          tradeValue,
          room.buyerBrokerCommission,
        );
        room.invitedSellerBrokerId = new Types.ObjectId(userId);
      } else {
        room.sellerBrokerId = new Types.ObjectId(userId);
        room.set('invitedSellerBrokerId', undefined);
        room.sellerBrokerCommission = await this.commissionForBroker(
          userId,
          tradeValue,
          room.sellerBrokerCommission,
        );
        room.invitedBuyerBrokerId = new Types.ObjectId(userId);
      }

      room.participants = [
        ...room.participants.filter(
          (p) =>
            !(
              p.userId.toString() === userId &&
              p.role === DealRoomParticipantRole.COMMON_BROKER
            ),
        ),
        {
          userId: new Types.ObjectId(userId),
          role: acceptedRole,
          status: DealRoomParticipantStatus.ACCEPTED,
          respondedAt,
          notes: dto.notes,
        },
        {
          userId: new Types.ObjectId(userId),
          role: pendingRole,
          status: DealRoomParticipantStatus.INVITED,
          respondedAt: undefined,
        },
      ];

      this.updateBrokerAssignmentHistoryResponse(
        room,
        userId,
        DealRoomParticipantRole.COMMON_BROKER,
        DealRoomParticipantStatus.ACCEPTED,
        `Accepted ${requestedSide}-side only.${dto.notes ? ` ${dto.notes}` : ''}`,
      );
      this.recordBrokerAssignmentHistory(room, {
        brokerId: userId,
        side:
          requestedSide === 'buyer'
            ? DealRoomBrokerSide.BUYER
            : DealRoomBrokerSide.SELLER,
        status: DealRoomParticipantStatus.ACCEPTED,
        respondedAt,
        notes: dto.notes,
      });
      // Fresh invite entry for the remaining side (restarts the response window).
      this.recordBrokerAssignmentHistory(room, {
        brokerId: userId,
        side:
          requestedSide === 'buyer'
            ? DealRoomBrokerSide.SELLER
            : DealRoomBrokerSide.BUYER,
      });

      room.assignmentMode = this.inferAssignmentMode(
        room.buyerBrokerId?.toString() ?? room.invitedBuyerBrokerId?.toString(),
        room.sellerBrokerId?.toString() ??
          room.invitedSellerBrokerId?.toString(),
        undefined,
      );
      room.coordinationChecklist = mergeChecklistPreservingProgress(
        room.coordinationChecklist,
        buildCoordinationChecklist(room.assignmentMode),
      );

      this.pushSystemMessage(
        room,
        `${name} accepted the ${requestedSide}-side assignment. ${
          requestedSide === 'buyer' ? 'Seller' : 'Buyer'
        }-side acceptance is still pending.${dto.notes ? ` Note: ${dto.notes}` : ''}`,
        userId,
        acceptedRole,
      );
      respondedRoles.push(acceptedRole);
    } else if (dto.status === DealRoomParticipantStatus.ACCEPTED) {
      const targets = requestedSide
        ? invitedEntries.filter(
            (p) =>
              p.role ===
              (requestedSide === 'buyer'
                ? DealRoomParticipantRole.BUYER_BROKER
                : DealRoomParticipantRole.SELLER_BROKER),
          )
        : invitedEntries;
      if (!targets.length) {
        throw new BadRequestException(
          'No pending invite for the requested side',
        );
      }

      for (const participant of targets) {
        participant.status = DealRoomParticipantStatus.ACCEPTED;
        participant.respondedAt = new Date();
        participant.notes = dto.notes;
        this.updateBrokerAssignmentHistoryResponse(
          room,
          userId,
          participant.role,
          DealRoomParticipantStatus.ACCEPTED,
          dto.notes,
        );

        if (participant.role === DealRoomParticipantRole.BUYER_BROKER) {
          room.buyerBrokerId = new Types.ObjectId(userId);
          room.set('invitedBuyerBrokerId', undefined);
          room.buyerBrokerCommission = await this.commissionForBroker(
            userId,
            tradeValue,
            room.buyerBrokerCommission,
          );
        } else if (participant.role === DealRoomParticipantRole.SELLER_BROKER) {
          room.sellerBrokerId = new Types.ObjectId(userId);
          room.set('invitedSellerBrokerId', undefined);
          room.sellerBrokerCommission = await this.commissionForBroker(
            userId,
            tradeValue,
            room.sellerBrokerCommission,
          );
        } else if (participant.role === DealRoomParticipantRole.COMMON_BROKER) {
          room.commonBrokerId = new Types.ObjectId(userId);
          if (room.invitedCommonBrokerId?.toString() === userId) {
            room.set('invitedCommonBrokerId', undefined);
          }
          room.buyerBrokerCommission = await this.commissionForBroker(
            userId,
            tradeValue,
            room.buyerBrokerCommission,
          );
          room.sellerBrokerCommission = await this.commissionForBroker(
            userId,
            tradeValue,
            room.sellerBrokerCommission,
          );
        }
        respondedRoles.push(participant.role);
      }

      this.pushSystemMessage(
        room,
        `${name} accepted the deal assignment.${dto.notes ? ` Note: ${dto.notes}` : ''}`,
        userId,
        respondedRoles[0],
      );

      // The same broker has now accepted both sides separately —
      // promote to a single common-broker mandate with both commissions.
      if (
        room.buyerBrokerId?.toString() === userId &&
        room.sellerBrokerId?.toString() === userId
      ) {
        const respondedAt = new Date();
        room.commonBrokerId = new Types.ObjectId(userId);
        room.set('buyerBrokerId', undefined);
        room.set('sellerBrokerId', undefined);
        room.set('invitedBuyerBrokerId', undefined);
        room.set('invitedSellerBrokerId', undefined);
        room.set('invitedCommonBrokerId', undefined);
        room.buyerBrokerCommission = await this.commissionForBroker(
          userId,
          tradeValue,
          room.buyerBrokerCommission,
        );
        room.sellerBrokerCommission = await this.commissionForBroker(
          userId,
          tradeValue,
          room.sellerBrokerCommission,
        );
        room.participants = [
          ...room.participants.filter(
            (p) =>
              !(p.userId.toString() === userId && this.isBrokerRole(p.role)),
          ),
          {
            userId: new Types.ObjectId(userId),
            role: DealRoomParticipantRole.COMMON_BROKER,
            status: DealRoomParticipantStatus.ACCEPTED,
            respondedAt,
            notes: dto.notes,
          },
        ];
        this.recordBrokerAssignmentHistory(room, {
          brokerId: userId,
          side: DealRoomBrokerSide.COMMON,
          status: DealRoomParticipantStatus.ACCEPTED,
          respondedAt,
          notes: 'Accepted both sides as common broker.',
        });
        room.assignmentMode = BrokerAssignmentMode.COMMON_INTRODUCING;
        room.coordinationChecklist = mergeChecklistPreservingProgress(
          room.coordinationChecklist,
          buildCoordinationChecklist(room.assignmentMode),
        );
        this.pushSystemMessage(
          room,
          `${name} is now the common broker for both buyer and seller.`,
          userId,
          DealRoomParticipantRole.COMMON_BROKER,
        );
      }
    } else {
      // Reject all currently invited roles for this broker. Already-accepted
      // mandates (e.g. a previously accepted side) are not affected.
      for (const participant of invitedEntries) {
        participant.status = DealRoomParticipantStatus.REJECTED;
        participant.respondedAt = new Date();
        participant.notes = dto.notes;
        this.updateBrokerAssignmentHistoryResponse(
          room,
          userId,
          participant.role,
          DealRoomParticipantStatus.REJECTED,
          dto.notes,
        );

        if (participant.role === DealRoomParticipantRole.BUYER_BROKER) {
          if (room.invitedBuyerBrokerId?.toString() === userId) {
            room.set('invitedBuyerBrokerId', undefined);
          }
        } else if (participant.role === DealRoomParticipantRole.SELLER_BROKER) {
          if (room.invitedSellerBrokerId?.toString() === userId) {
            room.set('invitedSellerBrokerId', undefined);
          }
        } else if (participant.role === DealRoomParticipantRole.COMMON_BROKER) {
          if (room.invitedCommonBrokerId?.toString() === userId) {
            room.set('invitedCommonBrokerId', undefined);
          }
        }
        respondedRoles.push(participant.role);
      }

      this.pushSystemMessage(
        room,
        `${name} rejected the deal assignment.${dto.notes ? ` Reason: ${dto.notes}` : ''}`,
        userId,
        respondedRoles[0],
      );
    }

    syncAllCommissionTriggers(room);
    this.syncBrokerCoordinationStatus(room);
    await room.save();
    for (const role of respondedRoles) {
      await this.notifyBrokerInviteResponse(
        room,
        name,
        role,
        dto.status as
          | DealRoomParticipantStatus.ACCEPTED
          | DealRoomParticipantStatus.REJECTED,
        dto.notes,
      );
    }

    if (dto.status === DealRoomParticipantStatus.REJECTED) {
      return {
        success: true,
        message: 'Deal assignment rejected',
        data: {
          dealRoomId: id,
          brokerInviteStatus: DealRoomParticipantStatus.REJECTED,
          brokerCoordinationStatus: room.brokerCoordinationStatus,
        },
      };
    }

    return this.findOne(id, userId);
  }

  async brokerAcceptDeal(
    userId: string,
    id: string,
    notes?: string,
    side?: 'buyer' | 'seller' | 'both',
  ) {
    return this.respondToInvite(userId, id, {
      status: DealRoomParticipantStatus.ACCEPTED,
      notes,
      side,
    });
  }

  async brokerRejectDeal(userId: string, id: string, notes?: string) {
    return this.respondToInvite(userId, id, {
      status: DealRoomParticipantStatus.REJECTED,
      notes,
    });
  }

  async updateBrokerCommissionPayment(
    userId: string,
    id: string,
    dto: UpdateBrokerCommissionPaymentDto,
  ) {
    const room = await this.dealRoomModel.findById(id).exec();
    if (!room) throw new NotFoundException('Deal room not found');

    const paymentSide: 'buyer' | 'seller' =
      dto.side === 'buyer_broker' ? 'buyer' : 'seller';

    if (dto.side === 'buyer_broker') {
      if (room.buyerId.toString() !== userId) {
        throw new ForbiddenException(
          'Only the buyer can update buyer-broker commission payment',
        );
      }
      if (!room.buyerBrokerId && !room.commonBrokerId) {
        throw new BadRequestException('This deal has no buyer-side broker');
      }
      if (!isSideChecklistComplete(room, 'buyer')) {
        throw new BadRequestException(
          'Buyer-side broker must complete all coordination checklist items before commission can be updated',
        );
      }
      room.buyerBrokerCommission = {
        ...(room.buyerBrokerCommission ?? {}),
        paymentStatus: dto.paymentStatus,
        paymentUpdatedBy: new Types.ObjectId(userId),
        paymentUpdatedAt: new Date(),
        paymentNotes: dto.notes,
        trigger: room.buyerBrokerCommission?.trigger,
      };
    } else {
      if (room.sellerId.toString() !== userId) {
        throw new ForbiddenException(
          'Only the seller can update seller-broker commission payment',
        );
      }
      if (!room.sellerBrokerId && !room.commonBrokerId) {
        throw new BadRequestException('This deal has no seller-side broker');
      }
      if (!isSideChecklistComplete(room, 'seller')) {
        throw new BadRequestException(
          'Seller-side broker must complete all coordination checklist items before commission can be updated',
        );
      }
      room.sellerBrokerCommission = {
        ...(room.sellerBrokerCommission ?? {}),
        paymentStatus: dto.paymentStatus,
        paymentUpdatedBy: new Types.ObjectId(userId),
        paymentUpdatedAt: new Date(),
        paymentNotes: dto.notes,
        trigger: room.sellerBrokerCommission?.trigger,
      };
    }

    applyCommissionTriggerForSide(room, paymentSide);
    syncGlobalDealCompletedChecklist(room);
    this.completeDealIfReady(
      room,
      userId,
      dto.side === 'buyer_broker'
        ? DealRoomParticipantRole.BUYER
        : DealRoomParticipantRole.SELLER,
      'Required broker commission has been settled. Deal marked completed.',
    );

    const label =
      dto.paymentStatus === BrokerCommissionPaymentStatus.PAID
        ? 'marked commission as paid'
        : dto.paymentStatus === BrokerCommissionPaymentStatus.MANUAL_APPROVAL
          ? 'marked commission for manual approval'
          : 'reset commission to pending';

    this.pushSystemMessage(
      room,
      `${dto.side === 'buyer_broker' ? 'Buyer' : 'Seller'} ${label}.`,
      userId,
      dto.side === 'buyer_broker'
        ? DealRoomParticipantRole.BUYER
        : DealRoomParticipantRole.SELLER,
    );

    await room.save();
    await this.notifyBrokerCommissionPaymentUpdated(
      room,
      dto.side === 'buyer_broker' ? room.buyerBrokerId : room.sellerBrokerId,
      dto.paymentStatus,
      paymentSide,
      userId,
      dto.notes,
    );
    return this.findOne(id, userId);
  }

  async syncCoordinationChecklistDefaults(userId: string, id: string) {
    const room = await this.findRoomForUser(id, userId);

    room.coordinationChecklist = mergeChecklistPreservingProgress(
      room.coordinationChecklist,
      buildCoordinationChecklist(room.assignmentMode),
    );

    syncAllCommissionTriggers(room);
    this.syncBrokerCoordinationStatus(room);
    await room.save();

    return this.findOne(id, userId);
  }

  async syncExistingCoordinationChecklists(
    dto: SyncExistingCoordinationChecklistsDto = {},
  ) {
    const dryRun = dto.dryRun === true;
    const limit =
      dto.limit && dto.limit > 0 ? Math.floor(dto.limit) : undefined;
    const query = this.dealRoomModel.find({});
    if (limit) {
      query.limit(limit);
    }
    const rooms = await query.exec();

    let updated = 0;
    const changedRoomIds: string[] = [];

    for (const room of rooms) {
      const previousSnapshot = JSON.stringify({
        checklist: room.coordinationChecklist ?? [],
        buyerCommission: room.buyerBrokerCommission,
        sellerCommission: room.sellerBrokerCommission,
      });
      room.coordinationChecklist = mergeChecklistPreservingProgress(
        room.coordinationChecklist,
        buildCoordinationChecklist(room.assignmentMode),
      );
      syncBrokerCommissionPaymentFromCheckpoints(room);
      syncAllCommissionTriggers(room);
      syncGlobalDealCompletedChecklist(room);
      this.syncBrokerCoordinationStatus(room);

      const afterSnapshot = JSON.stringify({
        checklist: room.coordinationChecklist ?? [],
        buyerCommission: room.buyerBrokerCommission,
        sellerCommission: room.sellerBrokerCommission,
      });
      if (previousSnapshot === afterSnapshot) {
        continue;
      }

      updated += 1;
      changedRoomIds.push(room._id.toString());
      if (!dryRun) {
        await room.save();
      }
    }

    return {
      success: true,
      scanned: rooms.length,
      updated,
      dryRun,
      changedRoomIds,
      message: dryRun
        ? 'Dry run completed. No records were persisted.'
        : 'Existing deal room coordination checklists synced successfully.',
    };
  }

  async updateCoordinationChecklistItem(
    userId: string,
    id: string,
    itemKey: string,
    dto: UpdateCoordinationChecklistDto,
  ) {
    const room = await this.findRoomForUser(id, userId);
    const participant = room.participants.find(
      (p) => p.userId.toString() === userId,
    );
    if (
      !participant ||
      participant.status === DealRoomParticipantStatus.REMOVED
    ) {
      throw new ForbiddenException('You are not part of this deal room');
    }

    if (this.ensureCoordinationChecklistDefaults(room)) {
      syncAllCommissionTriggers(room);
      this.syncBrokerCoordinationStatus(room);
    }

    const item = room.coordinationChecklist?.find((i) => i.key === itemKey);
    if (!item) {
      throw new NotFoundException('Checklist item not found');
    }
    if (item.key === 'deal_completed') {
      if (
        ![
          DealRoomParticipantRole.BUYER,
          DealRoomParticipantRole.SELLER,
        ].includes(participant.role)
      ) {
        throw new ForbiddenException(
          'Only buyer or seller can confirm deal completion',
        );
      }
      if (dto.status !== CoordinationChecklistStatus.DONE) {
        throw new BadRequestException(
          'Deal completion can only be confirmed as done',
        );
      }
      if (!this.canCompleteDeal(room)) {
        throw new BadRequestException(
          this.hasAcceptedBroker(room)
            ? 'Broker commission must be settled before this deal can be completed'
            : 'Buyer must confirm delivery before this deal can be completed',
        );
      }

      this.markDealCompleted(
        room,
        userId,
        participant.role,
        `${participant.role === DealRoomParticipantRole.BUYER ? 'Buyer' : 'Seller'} confirmed the deal is completed.`,
      );
      await room.save();
      await this.notifyCheckpointUpdated(room, userId, participant.role, item);
      return this.findOne(id, userId);
    }

    if (
      !canParticipantUpdateChecklistItem(
        room,
        participant.role,
        participant.status,
        item.key,
      )
    ) {
      if (this.isBrokerRole(participant.role)) {
        if (participant.status !== DealRoomParticipantStatus.ACCEPTED) {
          throw new BadRequestException(
            'Accept the deal assignment before updating coordination checklist',
          );
        }
      }
      throw new ForbiddenException(
        'You cannot update this coordination checklist item',
      );
    }

    if (
      this.isBrokerRole(participant.role) &&
      participant.status !== DealRoomParticipantStatus.ACCEPTED
    ) {
      throw new BadRequestException(
        'Accept the deal assignment before updating coordination checklist',
      );
    }

    item.status = dto.status;
    if (dto.assigneeLabel) item.assigneeLabel = dto.assigneeLabel;
    item.updatedAt = new Date();

    const commissionSideUpdated = applyBrokerCommissionPaymentForCheckpoint(
      room,
      item.key,
      dto.status,
    );
    if (
      commissionSideUpdated &&
      dto.status === CoordinationChecklistStatus.DONE
    ) {
      const commission =
        commissionSideUpdated === 'buyer'
          ? room.buyerBrokerCommission
          : room.sellerBrokerCommission;
      if (commission) {
        commission.paymentUpdatedBy = new Types.ObjectId(userId);
      }
    }

    if (this.isBrokerRole(participant.role)) {
      const side = brokerPartySide(participant.role);
      if (side) {
        applyCommissionTriggerForSide(room, side);
      }
    } else if (participant.role === DealRoomParticipantRole.COMMON_BROKER) {
      const side = getChecklistItemSide(item.key);
      if (side) {
        applyCommissionTriggerForSide(room, side);
      }
    } else if (participant.role === DealRoomParticipantRole.BUYER) {
      applyCommissionTriggerForSide(room, 'buyer');
    } else if (participant.role === DealRoomParticipantRole.SELLER) {
      applyCommissionTriggerForSide(room, 'seller');
    }
    // If the buyer is reopening the goods-received checkpoint and the deal was
    // already marked completed, reverse the completion before re-syncing so that
    // status, closedAt and brokerCoordinationStatus are all recalculated cleanly.
    if (
      item.key === 'delivery_confirmed' &&
      dto.status !== CoordinationChecklistStatus.DONE &&
      room.status === DealRoomStatus.COMPLETED
    ) {
      this.reopenDeal(room, userId, participant.role);
    }

    syncGlobalDealCompletedChecklist(room);
    this.syncBrokerCoordinationStatus(room);

    if (
      item.key === 'delivery_confirmed' &&
      (participant.role === DealRoomParticipantRole.BUYER ||
        participant.role === DealRoomParticipantRole.BUYER_BROKER ||
        participant.role === DealRoomParticipantRole.COMMON_BROKER) &&
      dto.status === CoordinationChecklistStatus.DONE
    ) {
      this.completeDealIfReady(
        room,
        userId,
        participant.role,
        'Buyer confirmed goods received. Deal marked completed.',
      );
    }

    await room.save();
    await this.notifyCheckpointUpdated(room, userId, participant.role, item);
    return this.findOne(id, userId);
  }

  async markBrokerCoordinationComplete(
    userId: string,
    id: string,
    notes?: string,
  ) {
    const room = await this.dealRoomModel.findById(id).exec();
    if (!room) throw new NotFoundException('Deal room not found');

    const participant = this.getBrokerParticipant(room, userId);
    if (
      !participant ||
      participant.status !== DealRoomParticipantStatus.ACCEPTED
    ) {
      throw new ForbiddenException(
        'Only an assigned broker who accepted the deal can complete coordination',
      );
    }

    const side = brokerPartySide(participant.role);
    if (!side || !isSideChecklistComplete(room, side)) {
      throw new BadRequestException(
        'Mark every coordination checklist item for your side as done before completing coordination',
      );
    }

    room.coordinationCompletedAt = new Date();
    applyCommissionTriggerForSide(room, side);
    syncGlobalDealCompletedChecklist(room);
    this.syncBrokerCoordinationStatus(room);
    this.completeDealIfReady(
      room,
      userId,
      participant.role,
      'Required broker coordination and commission are complete. Deal marked completed.',
    );

    const broker = await this.userModel
      .findById(userId)
      .select('fullName name')
      .lean()
      .exec();
    const name = broker?.fullName || broker?.name || 'Broker';
    this.pushSystemMessage(
      room,
      `${name} marked broker coordination as complete.${notes ? ` ${notes}` : ''}`,
      userId,
      participant.role,
    );

    await room.save();
    await this.notifyBrokerCoordinationComplete(
      room,
      userId,
      name,
      participant.role,
      notes,
    );
    return this.findOne(id, userId);
  }

  async addMessage(userId: string, id: string, dto: AddDealRoomMessageDto) {
    const room = await this.findRoomForUser(id, userId);
    const senderRole = this.getParticipantRole(room, userId);
    if (!senderRole) {
      throw new ForbiddenException('You are not part of this deal room');
    }

    room.messages.push({
      senderId: new Types.ObjectId(userId),
      senderRole,
      type: dto.type ?? DealRoomMessageType.NOTE,
      message: dto.message,
      createdAt: new Date(),
    });

    if (room.status === DealRoomStatus.OPEN) {
      room.status = DealRoomStatus.IN_NEGOTIATION;
    }

    await room.save();
    return this.findOne(id, userId);
  }

  async addDocument(userId: string, id: string, dto: AddDealRoomDocumentDto) {
    const room = await this.findRoomForUser(id, userId);
    room.documents.push({
      name: dto.name,
      url: dto.url,
      documentType: dto.documentType,
      uploadedBy: new Types.ObjectId(userId),
      uploadedAt: new Date(),
    });
    await room.save();
    return this.findOne(id, userId);
  }
}

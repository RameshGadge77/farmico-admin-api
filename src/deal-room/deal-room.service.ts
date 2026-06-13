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
  applyCommissionTriggerForSide,
  brokerPartySide,
  canBrokerUpdateChecklistItem,
  getSideCompletion,
  isSideChecklistComplete,
  syncAllCommissionTriggers,
  syncGlobalDealCompletedChecklist,
} from './deal-room-coordination.helper';
import { BrokerCommissionTrigger } from './schemas/deal-room.schema';

type LeanTradeContext = {
  trade?: Trade | null;
  buyOrder?: Order | null;
  sellOrder?: Order | null;
};

const USER_SELECT = 'name fullName email phone companyName profilePicture';
const CHECKLIST_LABEL_OVERRIDES: Record<string, string> = {
  documents_shared: 'Payment Done',
  delivery_confirmed: 'Goods Received',
};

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

    for (const room of rooms) {
      const [buyOrder, sellOrder] = await Promise.all([
        room.buyOrderId
          ? this.orderModel.findById(room.buyOrderId).exec()
          : null,
        room.sellOrderId
          ? this.orderModel.findById(room.sellOrderId).exec()
          : null,
      ]);

      const buyerBrokerIdStr = this.brokerIdFromOrderDoc(buyOrder);
      const sellerBrokerIdStr = this.brokerIdFromOrderDoc(sellOrder);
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
      const commonBrokerIdStr =
        buyerBrokerIdStr &&
        sellerBrokerIdStr &&
        buyerBrokerIdStr === sellerBrokerIdStr
          ? buyerBrokerIdStr
          : undefined;
      const buyerSideBrokerIdStr = commonBrokerIdStr
        ? undefined
        : buyerBrokerIdStr;
      const sellerSideBrokerIdStr = commonBrokerIdStr
        ? undefined
        : sellerBrokerIdStr;

      await Promise.all([
        this.assertActiveBroker(buyerBrokerIdStr),
        this.assertActiveBroker(sellerBrokerIdStr),
      ]);

      const prevAccBuyer = room.buyerBrokerId?.toString();
      const prevAccSeller = room.sellerBrokerId?.toString();
      const prevInvBuyer = room.invitedBuyerBrokerId?.toString();
      const prevInvSeller = room.invitedSellerBrokerId?.toString();
      const prevAccCommon = room.commonBrokerId?.toString();
      const prevInvCommon = room.invitedCommonBrokerId?.toString();

      const syncBuyerSide = async () => {
        if (buyerSideBrokerIdStr) {
          if (buyerBrokerStatus === DealRoomParticipantStatus.ACCEPTED) {
            if (room.buyerBrokerId?.toString() !== buyerSideBrokerIdStr) {
              room.buyerBrokerId = new Types.ObjectId(buyerSideBrokerIdStr);
            }
            room.buyerBrokerCommission = await this.commissionForBroker(
              buyerSideBrokerIdStr,
              (room.price ?? 0) * (room.quantity ?? 0),
              room.buyerBrokerCommission,
            );
            room.set('invitedBuyerBrokerId', undefined);
            return;
          }
          if (room.buyerBrokerId?.toString() === buyerSideBrokerIdStr) {
            room.set('invitedBuyerBrokerId', undefined);
            return;
          }
          if (room.buyerBrokerId) {
            room.set('buyerBrokerId', undefined);
            room.buyerBrokerCommission = undefined;
          }
          room.invitedBuyerBrokerId = new Types.ObjectId(buyerSideBrokerIdStr);
        } else {
          room.set('invitedBuyerBrokerId', undefined);
          if (room.buyerBrokerId) {
            room.set('buyerBrokerId', undefined);
            room.buyerBrokerCommission = undefined;
          }
        }
      };

      const syncSellerSide = async () => {
        if (sellerSideBrokerIdStr) {
          if (sellerBrokerStatus === DealRoomParticipantStatus.ACCEPTED) {
            if (room.sellerBrokerId?.toString() !== sellerSideBrokerIdStr) {
              room.sellerBrokerId = new Types.ObjectId(sellerSideBrokerIdStr);
            }
            room.sellerBrokerCommission = await this.commissionForBroker(
              sellerSideBrokerIdStr,
              (room.price ?? 0) * (room.quantity ?? 0),
              room.sellerBrokerCommission,
            );
            room.set('invitedSellerBrokerId', undefined);
            return;
          }
          if (room.sellerBrokerId?.toString() === sellerSideBrokerIdStr) {
            room.set('invitedSellerBrokerId', undefined);
            return;
          }
          if (room.sellerBrokerId) {
            room.set('sellerBrokerId', undefined);
            room.sellerBrokerCommission = undefined;
          }
          room.invitedSellerBrokerId = new Types.ObjectId(
            sellerSideBrokerIdStr,
          );
        } else {
          room.set('invitedSellerBrokerId', undefined);
          if (room.sellerBrokerId) {
            room.set('sellerBrokerId', undefined);
            room.sellerBrokerCommission = undefined;
          }
        }
      };

      const syncCommonSide = () => {
        if (commonBrokerIdStr) {
          const commonAccepted =
            buyerBrokerStatus === DealRoomParticipantStatus.ACCEPTED &&
            sellerBrokerStatus === DealRoomParticipantStatus.ACCEPTED;
          if (commonAccepted) {
            room.commonBrokerId = new Types.ObjectId(commonBrokerIdStr);
            room.set('invitedCommonBrokerId', undefined);
            return;
          }
          if (room.commonBrokerId) {
            room.set('commonBrokerId', undefined);
          }
          room.invitedCommonBrokerId = new Types.ObjectId(commonBrokerIdStr);
        } else {
          room.set('invitedCommonBrokerId', undefined);
          if (room.commonBrokerId) {
            room.set('commonBrokerId', undefined);
          }
        }
      };

      await syncBuyerSide();
      await syncSellerSide();
      syncCommonSide();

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
        if (
          np.role === DealRoomParticipantRole.BUYER_BROKER &&
          buyerBrokerStatus === DealRoomParticipantStatus.ACCEPTED
        ) {
          np.status = DealRoomParticipantStatus.ACCEPTED;
          np.respondedAt = buyOrder?.brokerRespondedAt ?? new Date();
        }
        if (
          np.role === DealRoomParticipantRole.SELLER_BROKER &&
          sellerBrokerStatus === DealRoomParticipantStatus.ACCEPTED
        ) {
          np.status = DealRoomParticipantStatus.ACCEPTED;
          np.respondedAt = sellOrder?.brokerRespondedAt ?? new Date();
        }
        if (
          np.role === DealRoomParticipantRole.COMMON_BROKER &&
          buyerBrokerStatus === DealRoomParticipantStatus.ACCEPTED &&
          sellerBrokerStatus === DealRoomParticipantStatus.ACCEPTED
        ) {
          np.status = DealRoomParticipantStatus.ACCEPTED;
          np.respondedAt =
            buyOrder?.brokerRespondedAt ??
            sellOrder?.brokerRespondedAt ??
            new Date();
        }
      }
      room.participants = fresh;

      const nextInvBuyer = room.invitedBuyerBrokerId?.toString();
      const nextInvSeller = room.invitedSellerBrokerId?.toString();
      const nextInvCommon = room.invitedCommonBrokerId?.toString();

      if (
        commonBrokerIdStr &&
        nextInvCommon &&
        nextInvCommon !== prevInvCommon
      ) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: commonBrokerIdStr,
          side: DealRoomBrokerSide.COMMON,
        });
      }

      if (
        buyerSideBrokerIdStr &&
        nextInvBuyer &&
        nextInvBuyer !== prevInvBuyer
      ) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: buyerSideBrokerIdStr,
          side: DealRoomBrokerSide.BUYER,
          assignedFromOrderId: buyOrder?._id?.toString(),
        });
      }

      if (
        sellerSideBrokerIdStr &&
        nextInvSeller &&
        nextInvSeller !== prevInvSeller
      ) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: sellerSideBrokerIdStr,
          side: DealRoomBrokerSide.SELLER,
          assignedFromOrderId: sellOrder?._id?.toString(),
        });
      }

      if (prevInvBuyer && prevInvBuyer !== nextInvBuyer) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: prevInvBuyer,
          side: DealRoomBrokerSide.BUYER,
          status:
            rejectedBuyerBrokerIdStr === prevInvBuyer
              ? DealRoomParticipantStatus.REJECTED
              : DealRoomParticipantStatus.REMOVED,
          notes:
            rejectedBuyerBrokerIdStr === prevInvBuyer
              ? buyOrder?.brokerResponseNotes
              : 'Buyer-side broker invite was replaced or removed.',
        });
      }

      if (prevInvSeller && prevInvSeller !== nextInvSeller) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: prevInvSeller,
          side: DealRoomBrokerSide.SELLER,
          status:
            rejectedSellerBrokerIdStr === prevInvSeller
              ? DealRoomParticipantStatus.REJECTED
              : DealRoomParticipantStatus.REMOVED,
          notes:
            rejectedSellerBrokerIdStr === prevInvSeller
              ? sellOrder?.brokerResponseNotes
              : 'Seller-side broker invite was replaced or removed.',
        });
      }

      if (prevInvCommon && prevInvCommon !== nextInvCommon) {
        this.recordBrokerAssignmentHistory(room, {
          brokerId: prevInvCommon,
          side: DealRoomBrokerSide.COMMON,
          status: DealRoomParticipantStatus.REMOVED,
          notes: 'Common broker invite was replaced or removed.',
        });
      }

      if (
        commonBrokerIdStr &&
        nextInvCommon &&
        nextInvCommon !== prevInvCommon
      ) {
        const broker = await this.userModel
          .findById(commonBrokerIdStr)
          .select('fullName name')
          .lean()
          .exec();
        const name = broker?.fullName || broker?.name || 'Broker';
        this.pushSystemMessage(
          room,
          `${name} was invited as common broker (pending acceptance).`,
          commonBrokerIdStr,
          DealRoomParticipantRole.COMMON_BROKER,
        );
      }

      if (
        buyerSideBrokerIdStr &&
        nextInvBuyer &&
        nextInvBuyer !== prevInvBuyer
      ) {
        const broker = await this.userModel
          .findById(buyerSideBrokerIdStr)
          .select('fullName name')
          .lean()
          .exec();
        const name = broker?.fullName || broker?.name || 'Broker';
        this.pushSystemMessage(
          room,
          `${name} was invited as buyer-side broker (pending acceptance).`,
          buyerSideBrokerIdStr,
          DealRoomParticipantRole.BUYER_BROKER,
        );
      }

      if (
        sellerSideBrokerIdStr &&
        nextInvSeller &&
        nextInvSeller !== prevInvSeller
      ) {
        const broker = await this.userModel
          .findById(sellerSideBrokerIdStr)
          .select('fullName name')
          .lean()
          .exec();
        const name = broker?.fullName || broker?.name || 'Broker';
        this.pushSystemMessage(
          room,
          `${name} was invited as seller-side broker (pending acceptance).`,
          sellerSideBrokerIdStr,
          DealRoomParticipantRole.SELLER_BROKER,
        );
      }

      if (!buyerBrokerIdStr && (prevAccBuyer || prevInvBuyer)) {
        this.pushSystemMessage(
          room,
          'Buyer-side broker assignment was removed from the order.',
          buyerId,
          DealRoomParticipantRole.BUYER,
        );
      }

      if (!sellerBrokerIdStr && (prevAccSeller || prevInvSeller)) {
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
      syncedRoomIds.push(room._id.toString());
    }

    return {
      synced: true,
      dealRoomId: syncedRoomIds[0],
      dealRoomIds: syncedRoomIds,
    };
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
    const title = accepted ? 'Broker accepted' : 'Broker rejected';
    const roleLabel =
      role === DealRoomParticipantRole.BUYER_BROKER
        ? 'buyer-side broker'
        : role === DealRoomParticipantRole.SELLER_BROKER
          ? 'seller-side broker'
          : 'common broker';
    const event = accepted ? 'broker_deal_accepted' : 'broker_deal_rejected';
    const message = `${brokerName} ${accepted ? 'accepted' : 'rejected'} the ${roleLabel} assignment for ${this.dealRoomCode(room)}.`;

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
        action === 'invited'
          ? NotificationType.INFO
          : NotificationType.WARNING,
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
    const recipientId = this.idString(brokerId);
    if (!recipientId) return;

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

    await this.publishDealRoomNotification(room, recipientId, {
      title: 'Commission updated',
      message: `Your ${side}-side broker commission was ${label} for ${this.dealRoomCode(room)}.`,
      type:
        paymentStatus === BrokerCommissionPaymentStatus.PAID
          ? NotificationType.SUCCESS
          : NotificationType.INFO,
      event,
      side,
      metadata: {
        actorUserId,
        paymentStatus,
        notes,
      },
    });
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
        ? `Trade — ${params.symbol}`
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
    const filter = this.roomQueryForRole(userId, role, query);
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
      .populate('productId', 'name category')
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

  async findOne(id: string, userId: string) {
    const room = await this.findRoomForUser(id, userId);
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
      { path: 'productId', select: 'name category' },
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
          label: CHECKLIST_LABEL_OVERRIDES[item.key] ?? item.label,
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

    room.assignmentMode = nextAssignmentMode;
    room.coordinationChecklist = mergeChecklistPreservingProgress(
      room.coordinationChecklist,
      buildCoordinationChecklist(nextAssignmentMode),
    );

    const effBuyer =
      room.buyerBrokerId?.toString() ?? room.invitedBuyerBrokerId?.toString();
    const effSeller =
      room.sellerBrokerId?.toString() ?? room.invitedSellerBrokerId?.toString();

    const freshParticipants = this.participantPayload(
      room.buyerId.toString(),
      room.sellerId.toString(),
      {
        buyerBrokerId: effBuyer,
        sellerBrokerId: effSeller,
        commonBrokerId:
          room.commonBrokerId?.toString() ??
          room.invitedCommonBrokerId?.toString(),
      },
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

    const participant = this.getBrokerParticipant(room, userId);
    if (!participant || !this.isBrokerRole(participant.role)) {
      throw new ForbiddenException(
        'Only an invited broker can accept or reject this deal',
      );
    }
    if (participant.status !== DealRoomParticipantStatus.INVITED) {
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

    participant.status = dto.status;
    participant.respondedAt = new Date();
    participant.notes = dto.notes;
    this.updateBrokerAssignmentHistoryResponse(
      room,
      userId,
      participant.role,
      dto.status,
      dto.notes,
    );

    const tradeValue = (room.price ?? 0) * (room.quantity ?? 0);

    if (dto.status === DealRoomParticipantStatus.ACCEPTED) {
      if (participant.role === DealRoomParticipantRole.BUYER_BROKER) {
        room.buyerBrokerId = new Types.ObjectId(userId);
        room.set('invitedBuyerBrokerId', undefined);
        room.buyerBrokerCommission = await this.commissionForBroker(
          userId,
          tradeValue,
        );
      } else if (participant.role === DealRoomParticipantRole.SELLER_BROKER) {
        room.sellerBrokerId = new Types.ObjectId(userId);
        room.set('invitedSellerBrokerId', undefined);
        room.sellerBrokerCommission = await this.commissionForBroker(
          userId,
          tradeValue,
        );
      } else if (participant.role === DealRoomParticipantRole.COMMON_BROKER) {
        room.commonBrokerId = new Types.ObjectId(userId);
        if (room.invitedCommonBrokerId?.toString() === userId) {
          room.set('invitedCommonBrokerId', undefined);
        }
      }
    } else if (dto.status === DealRoomParticipantStatus.REJECTED) {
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
    }

    const broker = await this.userModel
      .findById(userId)
      .select('fullName name')
      .lean()
      .exec();
    const name = broker?.fullName || broker?.name || 'Broker';

    if (dto.status === DealRoomParticipantStatus.ACCEPTED) {
      this.pushSystemMessage(
        room,
        `${name} accepted the deal assignment.${dto.notes ? ` Note: ${dto.notes}` : ''}`,
        userId,
        participant.role,
      );
    } else {
      this.pushSystemMessage(
        room,
        `${name} rejected the deal assignment.${dto.notes ? ` Reason: ${dto.notes}` : ''}`,
        userId,
        participant.role,
      );
    }

    syncAllCommissionTriggers(room);
    this.syncBrokerCoordinationStatus(room);
    await room.save();
    await this.notifyBrokerInviteResponse(
      room,
      name,
      participant.role,
      dto.status as
        | DealRoomParticipantStatus.ACCEPTED
        | DealRoomParticipantStatus.REJECTED,
      dto.notes,
    );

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

  async brokerAcceptDeal(userId: string, id: string, notes?: string) {
    return this.respondToInvite(userId, id, {
      status: DealRoomParticipantStatus.ACCEPTED,
      notes,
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
      if (!room.buyerBrokerId) {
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
      if (!room.sellerBrokerId) {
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
      item.key === 'delivery_confirmed' &&
      participant.role !== DealRoomParticipantRole.BUYER
    ) {
      throw new ForbiddenException('Only buyer can confirm goods received');
    }

    if (this.isBrokerRole(participant.role)) {
      if (participant.status !== DealRoomParticipantStatus.ACCEPTED) {
        throw new BadRequestException(
          'Accept the deal assignment before updating coordination checklist',
        );
      }
      const commonBrokerCanUpdate =
        participant.role === DealRoomParticipantRole.COMMON_BROKER &&
        item.key !== 'delivery_confirmed' &&
        item.key !== 'deal_completed';
      if (
        !commonBrokerCanUpdate &&
        !canBrokerUpdateChecklistItem(participant.role, item.assigneeRole)
      ) {
        throw new ForbiddenException(
          'You can only update coordination items for your broker side',
        );
      }
    } else if (participant.role === DealRoomParticipantRole.BUYER) {
      if (item.assigneeRole !== CoordinationAssigneeRole.BUYER) {
        throw new ForbiddenException(
          'Buyers can only update buyer-assigned checklist items',
        );
      }
    } else if (participant.role === DealRoomParticipantRole.SELLER) {
      if (item.assigneeRole !== CoordinationAssigneeRole.SELLER) {
        throw new ForbiddenException(
          'Sellers can only update seller-assigned checklist items',
        );
      }
    } else {
      throw new ForbiddenException(
        'You cannot update this coordination checklist item',
      );
    }

    item.status = dto.status;
    if (dto.assigneeLabel) item.assigneeLabel = dto.assigneeLabel;
    item.updatedAt = new Date();

    if (this.isBrokerRole(participant.role)) {
      const side = brokerPartySide(participant.role);
      if (side) {
        applyCommissionTriggerForSide(room, side);
      }
    } else if (participant.role === DealRoomParticipantRole.BUYER) {
      applyCommissionTriggerForSide(room, 'buyer');
    } else if (participant.role === DealRoomParticipantRole.SELLER) {
      applyCommissionTriggerForSide(room, 'seller');
    }
    syncGlobalDealCompletedChecklist(room);
    this.syncBrokerCoordinationStatus(room);

    if (
      item.key === 'delivery_confirmed' &&
      participant.role === DealRoomParticipantRole.BUYER &&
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

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { BrokerService } from '../broker/broker.service';
import { User } from '../users/user.schema';
import { AssignOrderBrokerDto } from './dto/assign-order-broker.dto';
import { OrderBrokerAssignedStatus } from './order-broker-assignment.enum';
import { Order } from './order.schema';

import { DealRoomService } from '../deal-room/deal-room.service';

const BROKER_USER_SELECT =
  'name fullName email phone companyName profilePicture';

const ASSIGNABLE_STATUSES = ['OPEN', 'PARTIALLY_FILLED', 'FILLED'];

@Injectable()
export class OrderBrokerService {
  constructor(
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(User.name) private userModel: Model<User>,
    private readonly brokerService: BrokerService,
    private readonly dealRoomService: DealRoomService,
  ) {}

  private async populateBrokerOnOrder(orderObj: any) {
    if (!orderObj.brokerId) {
      return orderObj;
    }

    if (
      typeof orderObj.brokerId === 'object' &&
      orderObj.brokerId !== null &&
      (orderObj.brokerId as { email?: string }).email
    ) {
      return orderObj;
    }

    const broker = await this.userModel
      .findById(orderObj.brokerId)
      .select(BROKER_USER_SELECT)
      .lean()
      .exec();

    orderObj.brokerId = broker ?? orderObj.brokerId;
    return orderObj;
  }

  private assertOrderOwner(order: Order, userId: string) {
    if (order.userId.toString() !== userId) {
      throw new ForbiddenException(
        'You can only manage broker assignment on your own orders',
      );
    }
  }

  private assertAssignableStatus(order: Order) {
    if (order.status === 'CANCELLED') {
      throw new BadRequestException(
        'Cannot assign a broker to a cancelled order',
      );
    }
    if (!ASSIGNABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(
        `Broker cannot be assigned when order status is ${order.status}`,
      );
    }
  }

  private async assertBrokerUser(brokerId: string, orderOwnerId: string) {
    if (brokerId === orderOwnerId) {
      throw new BadRequestException(
        'You cannot assign yourself as the broker for your own order',
      );
    }

    const brokerUser = await this.userModel
      .findById(brokerId)
      .select('_id')
      .exec();

    if (!brokerUser) {
      throw new BadRequestException('Broker user not found');
    }

    const brokerLicense =
      await this.brokerService.findActiveBrokerLicense(brokerId);

    if (!brokerLicense) {
      throw new BadRequestException(
        'Selected user does not have an active broker license',
      );
    }
  }

  async assignBrokerToOrder(
    orderId: string,
    userId: string,
    dto: AssignOrderBrokerDto,
  ) {
    const order = await this.orderModel.findById(orderId).exec();
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    this.assertOrderOwner(order, userId);
    this.assertAssignableStatus(order);
    await this.assertBrokerUser(dto.brokerId, userId);

    const updated = await this.orderModel
      .findByIdAndUpdate(
        orderId,
        {
          $set: {
            brokerId: new Types.ObjectId(dto.brokerId),
            brokerAssigned: OrderBrokerAssignedStatus.ASSIGNED,
            brokerAssignedAt: new Date(),
          },
          $unset: {
            brokerRespondedAt: '',
            brokerResponseNotes: '',
          },
          $push: {
            brokerAssignmentHistory: {
              brokerId: new Types.ObjectId(dto.brokerId),
              status: OrderBrokerAssignedStatus.ASSIGNED,
              assignedBy: new Types.ObjectId(userId),
              assignedAt: new Date(),
            },
          },
        },
        { new: true },
      )
      .populate('userId', 'name email')
      .populate('productId', 'name category')
      .exec();

    const orderObj = updated!.toObject();
    await this.populateBrokerOnOrder(orderObj);

    const dealRoomSync =
      await this.dealRoomService.syncDealRoomBrokersFromOrder(orderId);

    return {
      success: true,
      message: dealRoomSync.synced
        ? 'Broker assigned to order successfully. Deal room updated.'
        : 'Broker assigned to order successfully.',
      order: orderObj,
      dealRoomSync,
    };
  }

  async unassignBrokerFromOrder(orderId: string, userId: string) {
    const order = await this.orderModel.findById(orderId).exec();
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    this.assertOrderOwner(order, userId);
    this.assertAssignableStatus(order);

    const updated = await this.orderModel
      .findByIdAndUpdate(
        orderId,
        {
          $set: { brokerAssigned: OrderBrokerAssignedStatus.NONE },
          $unset: { brokerId: '', brokerAssignedAt: '' },
          ...(order.brokerId
            ? {
                $push: {
                  brokerAssignmentHistory: {
                    brokerId: order.brokerId,
                    status: OrderBrokerAssignedStatus.NONE,
                    assignedBy: new Types.ObjectId(userId),
                    assignedAt: new Date(),
                    notes: 'Broker was removed from order.',
                  },
                },
              }
            : {}),
        },
        { new: true },
      )
      .populate('userId', 'name email')
      .populate('productId', 'name category')
      .exec();

    const orderObj = updated!.toObject();
    await this.populateBrokerOnOrder(orderObj);

    const dealRoomSync =
      await this.dealRoomService.syncDealRoomBrokersFromOrder(orderId);

    return {
      success: true,
      message: dealRoomSync.synced
        ? 'Broker removed from order successfully. Deal room updated.'
        : 'Broker removed from order successfully.',
      order: orderObj,
      dealRoomSync,
    };
  }

  async findOrdersForAssignedBroker(
    brokerUserId: string,
    page = 1,
    limit = 20,
    status?: string,
  ) {
    const brokerLicense =
      await this.brokerService.findActiveBrokerLicense(brokerUserId);

    if (!brokerLicense) {
      throw new ForbiddenException(
        'An active broker license is required to view assigned orders',
      );
    }

    const pageNum = Math.max(1, page);
    const limitNum = Math.min(Math.max(1, limit), 100);
    const skip = (pageNum - 1) * limitNum;

    const filter: Record<string, unknown> = {
      brokerId: new Types.ObjectId(brokerUserId),
      brokerAssigned: {
        $in: [
          OrderBrokerAssignedStatus.ASSIGNED,
          OrderBrokerAssignedStatus.ACCEPTED,
        ],
      },
    };
    if (status) filter.status = status;

    const [orders, total] = await Promise.all([
      this.orderModel
        .find(filter)
        .populate('userId', 'name email fullName phone companyName')
        .populate('productId', 'name category')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .exec(),
      this.orderModel.countDocuments(filter),
    ]);

    const data = await Promise.all(
      orders.map(async (order) => {
        const orderObj = order.toObject();
        await this.populateBrokerOnOrder(orderObj);
        return orderObj;
      }),
    );

    return {
      success: true,
      data,
      pagination: {
        currentPage: pageNum,
        totalPages: Math.ceil(total / limitNum),
        total,
        hasNext: pageNum * limitNum < total,
        hasPrev: pageNum > 1,
      },
    };
  }

  async findUserOrdersWithBrokerAssigned(
    userId: string,
    page = 1,
    limit = 20,
    brokerId?: string,
  ) {
    const pageNum = Math.max(1, page);
    const limitNum = Math.min(Math.max(1, limit), 100);
    const skip = (pageNum - 1) * limitNum;

    const filter: Record<string, unknown> = {
      userId: new Types.ObjectId(userId),
      brokerAssigned: {
        $in: [
          OrderBrokerAssignedStatus.ASSIGNED,
          OrderBrokerAssignedStatus.ACCEPTED,
        ],
      },
      brokerId: { $exists: true, $ne: null },
    };
    if (brokerId) {
      filter.brokerId = new Types.ObjectId(brokerId);
    }

    const [orders, total] = await Promise.all([
      this.orderModel
        .find(filter)
        .populate('productId', 'name category')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .exec(),
      this.orderModel.countDocuments(filter),
    ]);

    const data = await Promise.all(
      orders.map(async (order) => {
        const orderObj = order.toObject();
        await this.populateBrokerOnOrder(orderObj);
        return orderObj;
      }),
    );

    return {
      success: true,
      data,
      pagination: {
        currentPage: pageNum,
        totalPages: Math.ceil(total / limitNum),
        total,
        hasNext: pageNum * limitNum < total,
        hasPrev: pageNum > 1,
      },
    };
  }

  getBrokerIdFromOrder(
    order: Pick<Order, 'brokerAssigned' | 'brokerId'> | null,
  ): string | undefined {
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
}

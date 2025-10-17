import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  OrderStatusFlow,
  OrderStatusEnum,
} from './schemas/order-status-flow.schema';
import {
  CreateOrderStatusFlowDto,
  OrderStatusFilterDto,
  AdminApprovalDto,
} from './dto/order-status.dto';
import { User } from '../users/user.schema';
import { Admin } from '../auth/admin.schema';

@Injectable()
export class OrderStatusService {
  constructor(
    @InjectModel(OrderStatusFlow.name)
    private orderStatusModel: Model<OrderStatusFlow>,
    @InjectModel(User.name)
    private userModel: Model<User>,
    @InjectModel(Admin.name)
    private adminModel: Model<Admin>,
  ) {}

  /**
   * Manually populate buyer/seller by checking both User and Admin collections
   */
  private async manuallyPopulateUsers(
    orders: OrderStatusFlow[],
  ): Promise<any[]> {
    const populatedOrders = [];

    for (const order of orders) {
      const orderObj = order.toObject();

      // Get buyer info
      let buyerInfo = null;
      if (order.buyer) {
        if (order.buyerModel === 'User') {
          buyerInfo = await this.userModel
            .findById(order.buyer)
            .select('name email')
            .exec();
        }
        if (!buyerInfo && order.buyerModel === 'Admin') {
          buyerInfo = await this.adminModel
            .findById(order.buyer)
            .select('name email')
            .exec();
        }
        // If still not found and buyerModel is User, try Admin collection
        if (!buyerInfo && order.buyerModel === 'User') {
          buyerInfo = await this.adminModel
            .findById(order.buyer)
            .select('name email')
            .exec();
        }
      }

      // Get seller info
      let sellerInfo = null;
      if (order.seller) {
        if (order.sellerModel === 'User') {
          sellerInfo = await this.userModel
            .findById(order.seller)
            .select('name email')
            .exec();
        }
        if (!sellerInfo && order.sellerModel === 'Admin') {
          sellerInfo = await this.adminModel
            .findById(order.seller)
            .select('name email')
            .exec();
        }
        // If still not found and sellerModel is User, try Admin collection
        if (!sellerInfo && order.sellerModel === 'User') {
          sellerInfo = await this.adminModel
            .findById(order.seller)
            .select('name email')
            .exec();
        }
      }

      populatedOrders.push({
        ...orderObj,
        buyer: buyerInfo,
        seller: sellerInfo,
      });
    }

    return populatedOrders;
  }

  /**
   * Create a new order status flow - automatically called when trade is executed
   */
  async createFromTrade(
    createDto: CreateOrderStatusFlowDto,
  ): Promise<OrderStatusFlow> {
    try {
      // Check if order status flow already exists for this trade + storage unit combination
      const existingQuery: any = {
        tradeId: createDto.tradeId,
      };
      
      // If storageUnitId is provided, include it in uniqueness check
      if (createDto.storageUnitId) {
        existingQuery.storageUnitId = createDto.storageUnitId;
      }
      
      const existing = await this.orderStatusModel.findOne(existingQuery);
      if (existing) {
        console.log(
          `Order status flow already exists for trade ${createDto.tradeId}${createDto.storageUnitId ? ` + storage ${createDto.storageUnitId}` : ''}`,
        );
        return existing;
      }

      const orderStatus = new this.orderStatusModel({
        ...createDto,
        tradeId: new Types.ObjectId(createDto.tradeId),
        buyOrderId: new Types.ObjectId(createDto.buyOrderId),
        sellOrderId: new Types.ObjectId(createDto.sellOrderId),
        buyer: new Types.ObjectId(createDto.buyer),
        seller: new Types.ObjectId(createDto.seller),
        status: OrderStatusEnum.TRADE_EXECUTED,
        tradeExecutedAt: new Date(),
      });

      const savedStatus = await orderStatus.save();
      console.log(
        `Order status flow created for trade ${createDto.tradeId} with status: ${savedStatus.status}`,
      );

      return savedStatus;
    } catch (error) {
      console.error('Error creating order status flow:', error);
      throw new BadRequestException('Failed to create order status flow');
    }
  }

  /**
   * Get all order status flows with optional filters
   */
  async findAll(filter: OrderStatusFilterDto = {}): Promise<any[]> {
    const query: any = {};

    if (filter.status) query.status = filter.status;
    if (filter.buyer) query.buyer = new Types.ObjectId(filter.buyer);
    if (filter.seller) query.seller = new Types.ObjectId(filter.seller);
    if (filter.symbol) query.symbol = filter.symbol;
    if (filter.tradeId) query.tradeId = new Types.ObjectId(filter.tradeId);

    // Add date range filtering
    if (filter.startDate || filter.endDate) {
      query.createdAt = {};
      if (filter.startDate) {
        query.createdAt.$gte = new Date(filter.startDate);
      }
      if (filter.endDate) {
        query.createdAt.$lte = new Date(filter.endDate);
      }
    }

    const orders = await this.orderStatusModel
      .find(query)
      .sort({ createdAt: -1 })
      .populate('reviewedBy', 'name email')
      .populate('dispatchApprovedBy', 'name email')
      .populate('deliveryConfirmedBy', 'name email')
      .populate('rejectedBy', 'name email')
      .exec();

    // Manually populate buyer and seller
    return this.manuallyPopulateUsers(orders);
  }

  /**
   * Get single order status flow by ID
   */
  async findOne(id: string): Promise<any> {
    const orderStatus = await this.orderStatusModel
      .findById(id)
      .populate('reviewedBy', 'name email')
      .populate('dispatchApprovedBy', 'name email')
      .populate('deliveryConfirmedBy', 'name email')
      .exec();

    if (!orderStatus) {
      throw new NotFoundException('Order status flow not found');
    }

    // Manually populate buyer and seller
    const [populatedOrder] = await this.manuallyPopulateUsers([orderStatus]);
    return populatedOrder;
  }

  /**
   * Get order status flow by trade ID
   */
  async findByTradeId(tradeId: string): Promise<any> {
    const orderStatus = await this.orderStatusModel
      .findOne({ tradeId: new Types.ObjectId(tradeId) })
      .populate('reviewedBy', 'name email')
      .populate('dispatchApprovedBy', 'name email')
      .populate('deliveryConfirmedBy', 'name email')
      .exec();

    if (!orderStatus) {
      throw new NotFoundException('Order status flow not found for this trade');
    }

    // Manually populate buyer and seller
    const [populatedOrder] = await this.manuallyPopulateUsers([orderStatus]);
    return populatedOrder;
  }

  /**
   * Admin approval to move status forward
   */
  async adminApproval(
    id: string,
    adminId: string,
    approvalDto: AdminApprovalDto,
  ): Promise<OrderStatusFlow> {
    const orderStatus = await this.orderStatusModel.findById(id);
    if (!orderStatus) {
      throw new NotFoundException('Order status flow not found');
    }

    // Auto-determine next status based on current status
    const currentStatus = orderStatus.status;
    let newStatus: OrderStatusEnum;

    switch (currentStatus) {
      case OrderStatusEnum.TRADE_EXECUTED:
        newStatus = OrderStatusEnum.UNDER_REVIEW;
        break;
      case OrderStatusEnum.UNDER_REVIEW:
        newStatus = OrderStatusEnum.DISPATCHED;
        break;
      case OrderStatusEnum.DISPATCHED:
        newStatus = OrderStatusEnum.DELIVERED;
        break;
      default:
        throw new BadRequestException(
          `Cannot approve order in status: ${currentStatus}`,
        );
    }

    if (!this.isValidStatusTransition(currentStatus, newStatus)) {
      throw new BadRequestException(
        `Invalid status transition from ${currentStatus} to ${newStatus}`,
      );
    }

    // Update timestamps and admin references based on new status
    const updateData: any = {
      status: newStatus,
    };

    switch (newStatus) {
      case OrderStatusEnum.UNDER_REVIEW:
        updateData.underReviewAt = new Date();
        updateData.reviewedBy = new Types.ObjectId(adminId);
        updateData.reviewNotes = approvalDto.notes;
        break;
      case OrderStatusEnum.DISPATCHED:
        updateData.dispatchedAt = new Date();
        updateData.dispatchApprovedBy = new Types.ObjectId(adminId);
        updateData.dispatchNotes = approvalDto.notes;
        break;
      case OrderStatusEnum.DELIVERED:
        updateData.deliveredAt = new Date();
        updateData.deliveryConfirmedBy = new Types.ObjectId(adminId);
        updateData.deliveryNotes = approvalDto.notes;
        break;
    }

    const updatedStatus = await this.orderStatusModel
      .findByIdAndUpdate(id, updateData, { new: true })
      .populate('reviewedBy', 'name email')
      .populate('dispatchApprovedBy', 'name email')
      .populate('deliveryConfirmedBy', 'name email')
      .exec();

    console.log(
      `Order status updated from ${currentStatus} to ${newStatus} by admin ${adminId}`,
    );

    return updatedStatus;
  }

  /**
   * Get orders pending admin review
   */
  async getPendingReview(): Promise<OrderStatusFlow[]> {
    return this.orderStatusModel
      .find({ status: OrderStatusEnum.TRADE_EXECUTED })
      .sort({ createdAt: 1 }) // Oldest first
      .exec();
  }

  /**
   * Get orders ready for dispatch
   */
  async getReadyForDispatch(): Promise<OrderStatusFlow[]> {
    return this.orderStatusModel
      .find({ status: OrderStatusEnum.UNDER_REVIEW })
      .sort({ underReviewAt: 1 })
      .exec();
  }

  /**
   * Get dispatched orders
   */
  async getDispatched(): Promise<OrderStatusFlow[]> {
    return this.orderStatusModel
      .find({ status: OrderStatusEnum.DISPATCHED })
      .sort({ dispatchedAt: 1 })
      .exec();
  }

  /**
   * Get status counts for dashboard with optional date range
   */
  async getStatusCounts(
    startDate?: string,
    endDate?: string,
  ): Promise<Record<string, number>> {
    const matchCondition: any = {};
    
    // Add date range filtering
    if (startDate || endDate) {
      matchCondition.createdAt = {};
      if (startDate) {
        matchCondition.createdAt.$gte = new Date(startDate);
      }
      if (endDate) {
        matchCondition.createdAt.$lte = new Date(endDate);
      }
    }

    const pipeline: any[] = [];
    
    // Add match stage only if there are conditions
    if (Object.keys(matchCondition).length > 0) {
      pipeline.push({ $match: matchCondition });
    }
    
    pipeline.push({
      $group: {
        _id: '$status',
        count: { $sum: 1 },
      },
    });

    const result = await this.orderStatusModel.aggregate(pipeline);

    const counts: Record<string, number> = {};
    result.forEach((item) => {
      counts[item._id] = item.count;
    });

    return counts;
  }

  /**
   * Validate if status transition is allowed
   */
  private isValidStatusTransition(
    current: OrderStatusEnum,
    next: OrderStatusEnum,
  ): boolean {
    const allowedTransitions: Record<OrderStatusEnum, OrderStatusEnum[]> = {
      [OrderStatusEnum.TRADE_EXECUTED]: [OrderStatusEnum.UNDER_REVIEW],
      [OrderStatusEnum.UNDER_REVIEW]: [OrderStatusEnum.DISPATCHED],
      [OrderStatusEnum.DISPATCHED]: [OrderStatusEnum.DELIVERED],
      [OrderStatusEnum.DELIVERED]: [], // Final status
      [OrderStatusEnum.REJECTED]: [], // Final status
    };

    return allowedTransitions[current]?.includes(next) ?? false;
  }

  /**
   * Get orders for a specific user (buyer or seller)
   */
  async getUserOrders(
    userId: string,
    userModel: string = 'User',
  ): Promise<OrderStatusFlow[]> {
    const userObjectId = new Types.ObjectId(userId);

    return this.orderStatusModel
      .find({
        $or: [
          { buyer: userObjectId, buyerModel: userModel },
          { seller: userObjectId, sellerModel: userModel },
        ],
      })
      .sort({ createdAt: -1 })
      .populate('reviewedBy', 'name email')
      .populate('dispatchApprovedBy', 'name email')
      .populate('deliveryConfirmedBy', 'name email')
      .exec();
  }

  /**
   * Approve order and move to next status in workflow
   */
  async approveOrder(
    id: string,
    adminId: string,
    notes?: string,
  ): Promise<OrderStatusFlow> {
    const orderStatus = await this.orderStatusModel.findById(id);

    if (!orderStatus) {
      throw new NotFoundException('Order status flow not found');
    }

    if (orderStatus.status === OrderStatusEnum.REJECTED) {
      throw new BadRequestException('Cannot approve a rejected order');
    }

    if (orderStatus.status === OrderStatusEnum.DELIVERED) {
      throw new BadRequestException('Order is already delivered');
    }

    // Determine next status and update fields based on current status
    let updateData: any = {};

    switch (orderStatus.status) {
      case OrderStatusEnum.TRADE_EXECUTED:
        updateData = {
          status: OrderStatusEnum.UNDER_REVIEW,
          underReviewAt: new Date(),
          reviewedBy: new Types.ObjectId(adminId),
          reviewNotes: notes,
        };
        break;

      case OrderStatusEnum.UNDER_REVIEW:
        updateData = {
          status: OrderStatusEnum.DISPATCHED,
          dispatchedAt: new Date(),
          dispatchApprovedBy: new Types.ObjectId(adminId),
          dispatchNotes: notes,
        };
        break;

      case OrderStatusEnum.DISPATCHED:
        updateData = {
          status: OrderStatusEnum.DELIVERED,
          deliveredAt: new Date(),
          deliveryConfirmedBy: new Types.ObjectId(adminId),
          deliveryNotes: notes,
        };
        break;

      default:
        throw new BadRequestException(
          `Cannot approve order in status: ${orderStatus.status}`,
        );
    }

    const updatedOrder = await this.orderStatusModel
      .findByIdAndUpdate(id, updateData, { new: true })
      .populate(
        'reviewedBy dispatchApprovedBy deliveryConfirmedBy',
        'name email',
      )
      .exec();

    console.log(
      `Order ${id} approved by admin ${adminId}. Status: ${orderStatus.status} → ${updateData.status}`,
    );

    // Manually populate buyer and seller
    const [populatedOrder] = await this.manuallyPopulateUsers([updatedOrder]);
    return populatedOrder;
  }

  /**
   * Reject order with reason
   */
  async rejectOrder(
    id: string,
    adminId: string,
    reason: string,
  ): Promise<OrderStatusFlow> {
    const orderStatus = await this.orderStatusModel.findById(id);

    if (!orderStatus) {
      throw new NotFoundException('Order status flow not found');
    }

    if (orderStatus.status === OrderStatusEnum.DELIVERED) {
      throw new BadRequestException('Cannot reject a delivered order');
    }

    if (orderStatus.status === OrderStatusEnum.REJECTED) {
      throw new BadRequestException('Order is already rejected');
    }

    const updateData = {
      status: OrderStatusEnum.REJECTED,
      rejectedAt: new Date(),
      rejectedBy: new Types.ObjectId(adminId),
      rejectionReason: reason,
    };

    const updatedOrder = await this.orderStatusModel
      .findByIdAndUpdate(id, updateData, { new: true })
      .populate('rejectedBy', 'name email')
      .exec();

    console.log(`Order ${id} rejected by admin ${adminId}. Reason: ${reason}`);

    // Manually populate buyer and seller
    const [populatedOrder] = await this.manuallyPopulateUsers([updatedOrder]);
    return populatedOrder;
  }

  /**
   * Bulk approve multiple orders
   */
  async bulkApprove(
    orderIds: string[],
    adminId: string,
    notes?: string,
  ): Promise<{ approved: OrderStatusFlow[]; failed: any[] }> {
    const approved: OrderStatusFlow[] = [];
    const failed: any[] = [];

    for (const id of orderIds) {
      try {
        const approvedOrder = await this.approveOrder(id, adminId, notes);
        approved.push(approvedOrder);
      } catch (error) {
        failed.push({ id, error: error.message });
      }
    }

    console.log(
      `Bulk approval completed: ${approved.length} approved, ${failed.length} failed`,
    );

    return { approved, failed };
  }

  /**
   * Get orders by specific status
   */
  async getOrdersByStatus(status: OrderStatusEnum): Promise<any[]> {
    const orders = await this.orderStatusModel
      .find({ status })
      .populate('reviewedBy', 'name email')
      .populate('dispatchApprovedBy', 'name email')
      .populate('deliveryConfirmedBy', 'name email')
      .populate('rejectedBy', 'name email')
      .sort({ createdAt: -1 })
      .exec();

    // Manually populate buyer and seller
    return this.manuallyPopulateUsers(orders);
  }

  /**
   * Get complete order history/timeline
   */
  async getOrderHistory(orderId: string): Promise<any> {
    const order = await this.orderStatusModel
      .findById(orderId)
      .populate('buyer', 'name email')
      .populate('seller', 'name email')
      .populate(
        'reviewedBy dispatchApprovedBy deliveryConfirmedBy rejectedBy',
        'name email',
      )
      .exec();

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const timeline = [
      {
        status: OrderStatusEnum.TRADE_EXECUTED,
        timestamp: order.tradeExecutedAt,
        admin: null,
        notes: 'Trade executed successfully',
      },
    ];

    if (order.underReviewAt) {
      timeline.push({
        status: OrderStatusEnum.UNDER_REVIEW,
        timestamp: order.underReviewAt,
        admin: order.reviewedBy,
        notes: order.reviewNotes || 'Order moved to review',
      });
    }

    if (order.dispatchedAt) {
      timeline.push({
        status: OrderStatusEnum.DISPATCHED,
        timestamp: order.dispatchedAt,
        admin: order.dispatchApprovedBy,
        notes: order.dispatchNotes || 'Order approved for dispatch',
      });
    }

    if (order.deliveredAt) {
      timeline.push({
        status: OrderStatusEnum.DELIVERED,
        timestamp: order.deliveredAt,
        admin: order.deliveryConfirmedBy,
        notes: order.deliveryNotes || 'Order delivered successfully',
      });
    }

    if (order.rejectedAt) {
      timeline.push({
        status: OrderStatusEnum.REJECTED,
        timestamp: order.rejectedAt,
        admin: order.rejectedBy,
        notes: order.rejectionReason || 'Order rejected',
      });
    }

    return {
      orderId: order._id,
      currentStatus: order.status,
      symbol: order.symbol,
      quantity: order.quantity,
      price: order.price,
      timeline: timeline.sort(
        (a, b) =>
          new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
      ),
    };
  }

  /**
   * Get admin dashboard data with counts and pending actions
   */
  async getAdminDashboard(startDate?: string, endDate?: string): Promise<any> {
    // Build date filter for getting filtered counts
    const statusCounts = await this.getStatusCounts(startDate, endDate);

    // Get recent pending actions (not filtered by date range)
    const [tradeExecuted, underReview, dispatched] = await Promise.all([
      this.getOrdersByStatus(OrderStatusEnum.TRADE_EXECUTED),
      this.getOrdersByStatus(OrderStatusEnum.UNDER_REVIEW),
      this.getOrdersByStatus(OrderStatusEnum.DISPATCHED),
    ]);

    return {
      summary: {
        trade_executed: statusCounts[OrderStatusEnum.TRADE_EXECUTED] || 0,
        under_review: statusCounts[OrderStatusEnum.UNDER_REVIEW] || 0,
        dispatched: statusCounts[OrderStatusEnum.DISPATCHED] || 0,
        delivered: statusCounts[OrderStatusEnum.DELIVERED] || 0,
        rejected: statusCounts[OrderStatusEnum.REJECTED] || 0,
        total_active:
          (statusCounts[OrderStatusEnum.TRADE_EXECUTED] || 0) +
          (statusCounts[OrderStatusEnum.UNDER_REVIEW] || 0) +
          (statusCounts[OrderStatusEnum.DISPATCHED] || 0),
        total_completed:
          (statusCounts[OrderStatusEnum.DELIVERED] || 0) +
          (statusCounts[OrderStatusEnum.REJECTED] || 0),
      },
      pending_actions: {
        awaiting_review: tradeExecuted.slice(0, 10), // Limit for performance
        ready_for_dispatch: underReview.slice(0, 10),
        pending_delivery_confirmation: dispatched.slice(0, 10),
      },
      filter_applied: !!(startDate || endDate),
      filter_period: {
        start: startDate,
        end: endDate,
      },
    };
  }
}

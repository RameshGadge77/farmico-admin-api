import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AtomicOrder, AtomicOrderStatus } from './schemas/atomic-order.schema';
import {
  CreateAtomicOrderDto,
  UpdateAtomicOrderDto,
  AtomicOrderFilterDto,
  DispatchGroupDto,
} from './dto/atomic-order.dto';

@Injectable()
export class AtomicOrderService {
  constructor(
    @InjectModel(AtomicOrder.name) private atomicOrderModel: Model<AtomicOrder>,
  ) {}

  /**
   * Create atomic order from trade execution
   */
  async createFromTrade(createDto: CreateAtomicOrderDto): Promise<AtomicOrder> {
    try {
      // Generate dispatch group ID based on storage location
      const dispatchGroupId = this.generateDispatchGroupId(
        createDto.warehouseLocation,
        createDto.storageUnit,
        createDto.seller,
      );

      const atomicOrder = new this.atomicOrderModel({
        ...createDto,
        tradeId: new Types.ObjectId(createDto.tradeId),
        buyOrderId: new Types.ObjectId(createDto.buyOrderId),
        sellOrderId: new Types.ObjectId(createDto.sellOrderId),
        buyer: new Types.ObjectId(createDto.buyer),
        seller: new Types.ObjectId(createDto.seller),
        dispatchGroupId,
        status: AtomicOrderStatus.PENDING,
      });

      const savedOrder = await atomicOrder.save();
      console.log(
        `✅ Atomic order created for trade ${createDto.tradeId} - Group: ${dispatchGroupId}`,
      );
      return savedOrder;
    } catch (error) {
      console.error(`❌ Failed to create atomic order:`, error.message);
      throw error;
    }
  }

  /**
   * Get all atomic orders with filters
   */
  async findAll(filter: AtomicOrderFilterDto = {}): Promise<AtomicOrder[]> {
    const query: any = {};

    if (filter.status) query.status = filter.status;
    if (filter.seller) query.seller = new Types.ObjectId(filter.seller);
    if (filter.buyer) query.buyer = new Types.ObjectId(filter.buyer);
    if (filter.symbol) query.symbol = filter.symbol;
    if (filter.storageUnit) query.storageUnit = filter.storageUnit;
    if (filter.warehouseLocation)
      query.warehouseLocation = filter.warehouseLocation;
    if (filter.dispatchGroupId) query.dispatchGroupId = filter.dispatchGroupId;
    if (filter.tradeId) query.tradeId = new Types.ObjectId(filter.tradeId);

    return this.atomicOrderModel
      .find(query)
      .populate('buyer', 'name email')
      .populate('seller', 'name email')
      .sort({ createdAt: -1 })
      .exec();
  }

  /**
   * Get single atomic order by ID
   */
  async findOne(id: string): Promise<AtomicOrder> {
    const order = await this.atomicOrderModel
      .findById(id)
      .populate('buyer', 'name email')
      .populate('seller', 'name email')
      .exec();

    if (!order) {
      throw new NotFoundException('Atomic order not found');
    }
    return order;
  }

  /**
   * Update atomic order
   */
  async update(
    id: string,
    updateDto: UpdateAtomicOrderDto,
  ): Promise<AtomicOrder> {
    const order = await this.atomicOrderModel.findByIdAndUpdate(id, updateDto, {
      new: true,
    });

    if (!order) {
      throw new NotFoundException('Atomic order not found');
    }
    return order;
  }

  /**
   * Get atomic orders grouped by dispatch location
   */
  async getOrdersGroupedByLocation(): Promise<any> {
    const pipeline = [
      {
        $match: { status: AtomicOrderStatus.PENDING },
      },
      {
        $group: {
          _id: {
            warehouseLocation: '$warehouseLocation',
            storageUnit: '$storageUnit',
            dispatchGroupId: '$dispatchGroupId',
          },
          orders: { $push: '$$ROOT' },
          totalQuantity: { $sum: '$quantity' },
          totalValue: { $sum: { $multiply: ['$quantity', '$price'] } },
          orderCount: { $sum: 1 },
          symbols: { $addToSet: '$symbol' },
        },
      },
      {
        $sort: { '_id.warehouseLocation': 1, '_id.storageUnit': 1 } as any,
      },
    ];

    return this.atomicOrderModel.aggregate(pipeline);
  }

  /**
   * Get atomic orders ready for dispatch grouping
   */
  async getOrdersReadyForDispatch(
    warehouseLocation: string,
    storageUnit: string,
  ): Promise<AtomicOrder[]> {
    return this.atomicOrderModel
      .find({
        warehouseLocation,
        storageUnit,
        status: AtomicOrderStatus.PENDING,
      })
      .populate('buyer', 'name email')
      .populate('seller', 'name email')
      .sort({ createdAt: 1 }) // Oldest first
      .exec();
  }

  /**
   * Mark orders as ready for dispatch
   */
  async markOrdersReadyForDispatch(orderIds: string[]): Promise<AtomicOrder[]> {
    const result = await this.atomicOrderModel.updateMany(
      { _id: { $in: orderIds.map((id) => new Types.ObjectId(id)) } },
      {
        status: AtomicOrderStatus.READY_FOR_DISPATCH,
        dispatchReadyAt: new Date(),
      },
    );

    console.log(
      `✅ Marked ${result.modifiedCount} orders as ready for dispatch`,
    );

    // Return updated orders
    return this.atomicOrderModel
      .find({ _id: { $in: orderIds.map((id) => new Types.ObjectId(id)) } })
      .exec();
  }

  /**
   * Mark orders as dispatched
   */
  async markOrdersDispatched(
    orderIds: string[],
    dispatchId: string,
  ): Promise<AtomicOrder[]> {
    const result = await this.atomicOrderModel.updateMany(
      { _id: { $in: orderIds.map((id) => new Types.ObjectId(id)) } },
      {
        status: AtomicOrderStatus.DISPATCHED,
        dispatchId: new Types.ObjectId(dispatchId),
        dispatchedAt: new Date(),
      },
    );

    console.log(
      `✅ Marked ${result.modifiedCount} orders as dispatched with dispatch ID ${dispatchId}`,
    );

    return this.atomicOrderModel
      .find({ _id: { $in: orderIds.map((id) => new Types.ObjectId(id)) } })
      .exec();
  }

  /**
   * Generate dispatch group ID based on location and seller
   */
  private generateDispatchGroupId(
    warehouseLocation: string,
    storageUnit: string,
    sellerId: string,
  ): string {
    const timestamp = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    return `${warehouseLocation}_${storageUnit}_${sellerId}_${timestamp}`;
  }

  /**
   * Get statistics for dashboard
   */
  async getStatistics(): Promise<any> {
    const pipeline = [
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalQuantity: { $sum: '$quantity' },
          totalValue: { $sum: { $multiply: ['$quantity', '$price'] } },
        },
      },
    ];

    const stats = await this.atomicOrderModel.aggregate(pipeline);

    const result: any = {};
    stats.forEach((stat) => {
      result[stat._id] = {
        count: stat.count,
        totalQuantity: stat.totalQuantity,
        totalValue: stat.totalValue,
      };
    });

    return result;
  }

  /**
   * Get orders by trade ID
   */
  async getOrdersByTradeId(tradeId: string): Promise<AtomicOrder[]> {
    return this.atomicOrderModel
      .find({ tradeId: new Types.ObjectId(tradeId) })
      .populate('buyer', 'name email')
      .populate('seller', 'name email')
      .exec();
  }
}

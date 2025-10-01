import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Dispatch } from './schemas/dispatch.schema';
import {
  CreateDispatchDto,
  UpdateDispatchDto,
  DispatchFilterDto,
} from './dto/dispatch.dto';
import { AtomicOrderService } from '../atomic-orders/atomic-order.service';
import { AtomicOrderStatus } from '../atomic-orders/schemas/atomic-order.schema';
import { format } from 'date-fns';

@Injectable()
export class DispatchService {
  constructor(
    @InjectModel(Dispatch.name) private dispatchModel: Model<Dispatch>,
    private atomicOrderService: AtomicOrderService,
  ) {}

  /**
   * Generate a unique dispatch ID
   * Format: DSP-YYMMDD-XXX (e.g., DSP-250927-001)
   */
  private async generateDispatchId(): Promise<string> {
    const dateString = format(new Date(), 'yyMMdd');
    let counter = 1;
    let dispatchId = `DSP-${dateString}-${counter.toString().padStart(3, '0')}`;

    // Keep generating until we find a unique one
    while (await this.dispatchModel.findOne({ dispatchId })) {
      counter++;
      dispatchId = `DSP-${dateString}-${counter.toString().padStart(3, '0')}`;
    }

    return dispatchId;
  }

  async create(createDto: CreateDispatchDto): Promise<Dispatch> {
    const dispatchId = await this.generateDispatchId();
    const dispatch = new this.dispatchModel({ ...createDto, dispatchId });
    return dispatch.save();
  }

  async findAll(filter: DispatchFilterDto = {}): Promise<Dispatch[]> {
    const query: any = { ...filter };
    return this.dispatchModel.find(query).sort({ createdAt: -1 }).exec();
  }

  async findOne(id: string): Promise<Dispatch> {
    const dispatch = await this.dispatchModel.findById(id);
    if (!dispatch) throw new NotFoundException('Dispatch not found');
    return dispatch;
  }

  async update(id: string, updateDto: UpdateDispatchDto): Promise<Dispatch> {
    const dispatch = await this.dispatchModel.findByIdAndUpdate(id, updateDto, {
      new: true,
    });
    if (!dispatch) throw new NotFoundException('Dispatch not found');
    return dispatch;
  }

  async remove(id: string): Promise<void> {
    const result = await this.dispatchModel.findByIdAndDelete(id);
    if (!result) throw new NotFoundException('Dispatch not found');
  }

  /**
   * Create dispatch from grouped atomic orders by warehouse/storage unit
   */
  async createFromAtomicOrders(
    warehouseLocation: string,
    storageUnit: string,
    notes?: string,
  ): Promise<Dispatch> {
    try {
      // Get atomic orders ready for dispatch from the specific location
      const atomicOrders =
        await this.atomicOrderService.getOrdersReadyForDispatch(
          warehouseLocation,
          storageUnit,
        );

      if (atomicOrders.length === 0) {
        throw new Error('No atomic orders found for dispatch consolidation');
      }

      // Group orders by buyer for consolidated dispatch
      const ordersByBuyer = this.groupOrdersByBuyer(atomicOrders);
      const dispatches: Dispatch[] = [];

      // Create dispatch entries for each buyer group
      for (const [buyerId, orders] of ordersByBuyer.entries()) {
        const firstOrder = orders[0];
        const totalQuantity = orders.reduce(
          (sum, order) => sum + order.quantity,
          0,
        );
        const totalValue = orders.reduce(
          (sum, order) => sum + order.quantity * order.price,
          0,
        );

        const dispatchId = await this.generateDispatchId();
        const dispatchData = {
          dispatchId,
          orderId: firstOrder.buyOrderId,
          buyer: firstOrder.buyer,
          buyerModel: firstOrder.buyerModel,
          seller: firstOrder.seller, // Primary seller (can be multi-seller dispatch)
          sellerModel: firstOrder.sellerModel,
          deliveryAddress: {
            line1: 'Address to be updated',
            line2: '',
            city: 'City to be updated',
            state: '',
            country: 'Country to be updated',
            postalCode: '',
          },
          sku: orders.map((o) => o.symbol).join(', '), // Combined SKUs
          quantity: totalQuantity,
          price: totalValue / totalQuantity, // Average price
          status: 'pending',
          warehouseLocation,
          storageUnit,
          atomicOrderIds: orders.map((o) => o._id),
          notes:
            notes ||
            `Consolidated dispatch from ${orders.length} atomic orders at ${warehouseLocation}/${storageUnit}`,
        };

        const dispatch = new this.dispatchModel(dispatchData);
        const savedDispatch = await dispatch.save();
        dispatches.push(savedDispatch);

        // Mark atomic orders as dispatched
        const orderIds = orders.map((o) => o._id.toString());
        await this.atomicOrderService.markOrdersDispatched(
          orderIds,
          savedDispatch._id.toString(),
        );

        console.log(
          `✅ Dispatch ${savedDispatch.dispatchId} created for buyer ${buyerId} with ${orders.length} atomic orders`,
        );
      }

      return dispatches[0]; // Return first dispatch for API response
    } catch (error) {
      console.error(
        `❌ Failed to create dispatch from atomic orders:`,
        error.message,
      );
      throw error;
    }
  }

  /**
   * Get orders grouped by warehouse location for dispatch processing
   */
  async getOrdersGroupedForDispatch(): Promise<any> {
    return this.atomicOrderService.getOrdersGroupedByLocation();
  }

  /**
   * Mark atomic orders as ready for dispatch
   */
  async markOrdersReadyForDispatch(orderIds: string[]): Promise<any> {
    return this.atomicOrderService.markOrdersReadyForDispatch(orderIds);
  }

  /**
   * Group atomic orders by buyer for consolidated dispatch
   */
  private groupOrdersByBuyer(orders: any[]): Map<string, any[]> {
    const grouped = new Map<string, any[]>();

    for (const order of orders) {
      const buyerId = order.buyer.toString();
      if (!grouped.has(buyerId)) {
        grouped.set(buyerId, []);
      }
      grouped.get(buyerId)!.push(order);
    }

    return grouped;
  }

  /**
   * @deprecated - This method is deprecated. Use createFromAtomicOrders instead.
   * Legacy method for creating dispatch from trade (now handled by atomic orders)
   */
  async createFromTrade(tradeData: any): Promise<Dispatch> {
    console.warn(
      '⚠️  createFromTrade is deprecated. Trade should create atomic orders instead.',
    );

    try {
      // Create dispatch record from trade data (legacy support)
      const dispatchData = {
        orderId: tradeData.buyOrderId,
        buyer: tradeData.buyerId,
        buyerModel: tradeData.buyerModel || 'User',
        seller: tradeData.sellerId,
        sellerModel: tradeData.sellerModel || 'User',
        deliveryAddress: tradeData.deliveryAddress || {
          line1: 'Address to be updated',
          line2: '',
          city: 'City to be updated',
          state: '',
          country: 'Country to be updated',
          postalCode: '',
        },
        sku: tradeData.symbol,
        quantity: tradeData.quantity,
        price: tradeData.price,
        status: 'pending',
        tradeReference: tradeData._id.toString(),
        notes: `Legacy dispatch created from trade execution on ${new Date().toISOString()}`,
      };

      const dispatch = new this.dispatchModel(dispatchData);
      const savedDispatch = await dispatch.save();

      console.log(`Legacy dispatch created for trade ${tradeData._id}`);
      return savedDispatch;
    } catch (error) {
      console.error(
        `Failed to create legacy dispatch from trade ${tradeData._id}:`,
        error.message,
      );
      throw error;
    }
  }
}

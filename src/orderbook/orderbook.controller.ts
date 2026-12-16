import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Patch,
  Delete,
  Query,
  BadRequestException,
  UseGuards,
  Request,
} from '@nestjs/common';
import { MatchingService } from './matching.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { ProductMarketService } from './product-market.service';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Order } from './order.schema';
import { Trade } from './trade.schema';
import { OrderBookManager } from './orderbook.manager';
import { JwtAuthGuard, JwtUserAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { Role } from '../common/roles.enum';
import { RolesGuard } from '../common/roles.guard';
import { Product } from '../products/schemas/product.schema';
import { ProductListing } from '../products/schemas/product-listing.schema';
import { SKU } from '../products/schemas/sku.schema';
import { OrderbookGateway } from './orderbook.gateway';
import { PriceGateway } from './price.gateway';
import { DispatchService } from '../dispatch/dispatch.service';
import { User } from '../users/user.schema';
import { NotFoundException } from '@nestjs/common';
import { UserAddressesService } from '../user-addresses/user-addresses.service';
import { OrderBrokerService } from './order-broker.service';
import { AssignOrderBrokerDto } from './dto/assign-order-broker.dto';
import {
  CoordinationChecklistStatus,
  DealRoom,
} from '../deal-room/schemas/deal-room.schema';

@Controller('orders')
export class OrderbookController {
  constructor(
    private readonly matchingService: MatchingService,
    private readonly orderBrokerService: OrderBrokerService,
    private readonly productMarketService: ProductMarketService,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(ProductListing.name)
    private listingModel: Model<ProductListing>,
    @InjectModel(SKU.name) private skuModel: Model<SKU>,
    @InjectModel(DealRoom.name) private dealRoomModel: Model<DealRoom>,
    private readonly orderbookGateway: OrderbookGateway,
    private readonly priceGateway: PriceGateway,
    private readonly dispatchService: DispatchService,
    private readonly userAddressesService: UserAddressesService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  async placeOrder(@Body() orderDto: CreateOrderDto, @Request() req) {
    const startedAt = Date.now();
    const userId =
      req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;

    try {
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }

      const userModel = req.user?.userType === 'admin' ? 'Admin' : 'User';
      const orderWithAuth = {
        ...orderDto,
        userId: userId.toString(),
        userModel: userModel,
      };

      console.log('[OrderPlacement] start', {
        userId: orderWithAuth.userId,
        side: orderWithAuth.side,
        orderType: orderWithAuth.orderType,
        productId: orderWithAuth.productId,
        productListingId: orderWithAuth.productListingId,
        quantity: orderWithAuth.quantity,
        price: orderWithAuth.price,
        symbol: orderWithAuth.symbol,
      });

      const result = await this.matchingService.placeOrder(orderWithAuth);

      console.log('[OrderPlacement] success', {
        orderId: result._id?.toString?.() ?? result._id,
        status: result.status,
        filledQuantity: result.filledQuantity,
        remainingQuantity: result.remainingQuantity,
        durationMs: Date.now() - startedAt,
      });

      return result;
    } catch (error) {
      console.error('[OrderPlacement] failed', {
        userId: userId?.toString?.() ?? userId,
        side: orderDto.side,
        orderType: orderDto.orderType,
        productId: orderDto.productId,
        productListingId: orderDto.productListingId,
        quantity: orderDto.quantity,
        durationMs: Date.now() - startedAt,
        message: error?.message,
      });
      throw new BadRequestException(`Failed to place order: ${error.message}`);
    }
  }

  @Patch(':orderId/assign-broker')
  @UseGuards(JwtAuthGuard)
  assignBrokerToOrder(
    @Param('orderId') orderId: string,
    @Body() dto: AssignOrderBrokerDto,
    @Request() req,
  ) {
    const userId =
      req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
    return this.orderBrokerService.assignBrokerToOrder(
      orderId,
      userId.toString(),
      dto,
    );
  }

  @Patch(':orderId/unassign-broker')
  @UseGuards(JwtAuthGuard)
  unassignBrokerFromOrder(@Param('orderId') orderId: string, @Request() req) {
    const userId =
      req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
    return this.orderBrokerService.unassignBrokerFromOrder(
      orderId,
      userId.toString(),
    );
  }

  @Get('broker/me')
  @UseGuards(JwtUserAuthGuard)
  getBrokerAssignedOrders(
    @Request() req,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('status') status?: string,
  ) {
    return this.orderBrokerService.findOrdersForAssignedBroker(
      req.user._id.toString(),
      page ? Number(page) : 1,
      limit ? Number(limit) : 20,
      status,
    );
  }

  @Get('me/broker-assigned')
  @UseGuards(JwtUserAuthGuard)
  getMyOrdersWithBrokerAssigned(
    @Request() req,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('brokerId') brokerId?: string,
  ) {
    return this.orderBrokerService.findUserOrdersWithBrokerAssigned(
      req.user._id.toString(),
      page ? Number(page) : 1,
      limit ? Number(limit) : 20,
      brokerId,
    );
  }

  @Get('markets')
  async getMarkets() {
    return this.productMarketService.getAllTradableProducts();
  }

  @Get('all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAllOrders(
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('symbol') symbol?: string,
    @Query('status') status?: string,
    @Query('side') side?: string,
    @Query('userId') userId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    try {
      // Validate and sanitize parameters
      const pageNum = Math.max(1, page);
      const limitNum = Math.min(Math.max(1, limit), 200);
      const skip = (pageNum - 1) * limitNum;

      // Build filter query
      const filter: any = {};
      if (symbol) filter.symbol = symbol;
      if (status) filter.status = status;
      if (side) filter.side = side;
      if (userId) filter.userId = new Types.ObjectId(userId);
      if (startDate || endDate) {
        filter.createdAt = {};
        if (startDate) filter.createdAt.$gte = new Date(startDate);
        if (endDate) filter.createdAt.$lte = new Date(endDate);
      }

      // Get orders with pagination
      const [orders, totalOrders] = await Promise.all([
        this.orderModel
          .find(filter)
          .populate('userId', 'name email')
          .populate({ path: 'productId', select: 'name category commodity', populate: { path: 'commodity', select: 'name' } })
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limitNum)
          .exec(),
        this.orderModel.countDocuments(filter),
      ]);

      const totalPages = Math.ceil(totalOrders / limitNum);

      return {
        orders: orders.map((order) => ({
          ...order.toObject(),
          filledQuantity: order.filledQuantity || 0,
          remainingQuantity:
            order.remainingQuantity ??
            order.quantity - (order.filledQuantity || 0),
        })),
        pagination: {
          currentPage: pageNum,
          totalPages,
          totalOrders,
          hasNext: pageNum < totalPages,
          hasPrev: pageNum > 1,
        },
      };
    } catch (error) {
      throw new BadRequestException(`Failed to get orders: ${error.message}`);
    }
  }

  @Get('/buyer/orders/:status')
  @UseGuards(JwtUserAuthGuard)
  async getBuyerOrders(@Param('status') status: string, @Request() req) {
    try {
      const userId = req.user._id;
      const orders = await this.orderModel
        .find({ userId, status, side: 'BUY' })
        .populate('userId', 'name email')
        .populate({
          path: 'productId',
          populate: [
            {
              path: 'packagingUnit',
            },
            {
              path: 'qualityType',
            },
            {
              path: 'category',
            },
          ],
        })
        .sort({ createdAt: -1 })
        .lean()
        .exec();

      const skuIds = [
        ...new Set(
          orders
            .map((o: any) => o.skuId || o.symbol)
            .filter((id): id is string => !!id),
        ),
      ];
      const skus = skuIds.length
        ? await this.skuModel
            .find({ skuId: { $in: skuIds } })
            .lean()
            .exec()
        : [];
      const skuMap = new Map(skus.map((s: any) => [s.skuId, s]));

      return orders.map((order: any) => ({
        ...order,
        sku:
          order.skuId || order.symbol
            ? (skuMap.get(order.skuId || order.symbol) ?? null)
            : null,
      }));
    } catch (error) {
      throw new BadRequestException(
        `Failed to get buyer orders: ${error.message}`,
      );
    }
  }

  @Get('/buyer/available_to_dispatch')
  @UseGuards(JwtUserAuthGuard)
  async getAvailableToDispatchOrders(@Request() req) {
    try {
      const userId = req.user._id;
      const orders = await this.orderModel
        .find({ userId, dispatched: false, status: 'FILLED', side: 'BUY' })
        .populate('userId', 'name email')
        .populate({
          path: 'productId',
          populate: [
            {
              path: 'packagingUnit',
            },
            {
              path: 'qualityType',
            },
            {
              path: 'category',
            },
          ],
        })
        .sort({ createdAt: -1 })
        .lean()
        .exec();

      const skuIds = [
        ...new Set(
          orders
            .map((o: any) => o.skuId || o.symbol)
            .filter((id): id is string => !!id),
        ),
      ];
      const skus = skuIds.length
        ? await this.skuModel
            .find({ skuId: { $in: skuIds } })
            .lean()
            .exec()
        : [];
      const skuMap = new Map(skus.map((s: any) => [s.skuId, s]));

      return orders.map((order: any) => ({
        ...order,
        sku:
          order.skuId || order.symbol
            ? (skuMap.get(order.skuId || order.symbol) ?? null)
            : null,
      }));
    } catch (error) {
      throw new BadRequestException(
        `Failed to get buyer orders: ${error.message}`,
      );
    }
  }

  @Get('/buyer/dispatched')
  @UseGuards(JwtUserAuthGuard)
  async getDispatchedOrders(@Request() req) {
    try {
      const userId = req.user._id;
      const orders = await this.orderModel
        .find({ userId, dispatched: true, side: 'BUY' })
        .populate('userId', 'name email')
        .populate({
          path: 'productId',
          populate: [
            {
              path: 'packagingUnit',
            },
            {
              path: 'qualityType',
            },
            {
              path: 'category',
            },
          ],
        })
        .sort({ createdAt: -1 })
        .lean()
        .exec();

      const skuIds = [
        ...new Set(
          orders
            .map((o: any) => o.skuId || o.symbol)
            .filter((id): id is string => !!id),
        ),
      ];
      const skus = skuIds.length
        ? await this.skuModel
            .find({ skuId: { $in: skuIds } })
            .lean()
            .exec()
        : [];
      const skuMap = new Map(skus.map((s: any) => [s.skuId, s]));

      return orders.map((order: any) => ({
        ...order,
        sku:
          order.skuId || order.symbol
            ? (skuMap.get(order.skuId || order.symbol) ?? null)
            : null,
      }));
    } catch (error) {
      throw new BadRequestException(
        `Failed to get buyer orders: ${error.message}`,
      );
    }
  }

  @Get('/buyer/retain_order/:orderId')
  @UseGuards(JwtUserAuthGuard)
  async retainOrder(@Param('orderId') orderId: string, @Request() req) {
    try {
      const userId = req.user._id;
      const order = await this.orderModel.findById(orderId).exec();
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      if (order.userId.toString() !== userId.toString()) {
        throw new BadRequestException('You can only transfer your own orders');
      }
      if (order.side !== 'BUY') {
        throw new BadRequestException('Only BUY orders can be transferred');
      }

      order.retained = true;
      order.dispatched = false;
      await order.save();

      await this.setDealRoomDispatchCheckpoint(
        orderId,
        CoordinationChecklistStatus.PENDING,
        'Ownership transfer requested',
      );
      return order;
    } catch (error) {
      throw new BadRequestException(`Failed to retain order: ${error.message}`);
    }
  }

  @Get('/buyer/dispatch_order/:orderId')
  @UseGuards(JwtUserAuthGuard)
  async dispatchOrder(@Param('orderId') orderId: string, @Request() req) {
    try {
      console.log({ orderId });
      const userId = req.user._id;

      // Find the order and verify it belongs to the user and is a BUY order
      const order = await this.orderModel
        .findById(orderId)
        .populate('productId')
        .exec();

      if (!order) {
        throw new NotFoundException('Order not found');
      }

      if (order.userId.toString() !== userId.toString()) {
        throw new BadRequestException('You can only dispatch your own orders');
      }

      if (order.side !== 'BUY') {
        throw new BadRequestException('Only BUY orders can be dispatched');
      }

      if (order.dispatched) {
        throw new BadRequestException('Order is already dispatched');
      }

      // Find trades for this buy order
      const trades = await this.tradeModel
        .find({ buyOrderId: new Types.ObjectId(orderId) })
        .exec();

      console.log({ trades, buyOrderId: orderId });
      if (trades.length === 0) {
        throw new BadRequestException(
          'No trades found for this order. Order must be filled before dispatch.',
        );
      }

      // Get the first trade (or you can handle multiple trades differently)
      const trade = trades[0];
      const sellOrder = await this.orderModel
        .findById(trade.sellOrderId)
        .exec();

      if (!sellOrder) {
        throw new NotFoundException('Sell order not found');
      }

      // Get buyer (user) to verify existence
      const buyer = await this.userModel.findById(userId).exec();
      if (!buyer) {
        throw new NotFoundException('Buyer not found');
      }

      const deliveryAddress = await this.userAddressesService.getDefaultByUser(
        userId.toString(),
      );

      if (!deliveryAddress) {
        throw new BadRequestException(
          'A delivery address is required for dispatch',
        );
      }

      // Get product for SKU
      const product = await this.productModel.findById(order.productId).exec();
      if (!product) {
        throw new NotFoundException('Product not found');
      }

      // Create dispatch entry
      const dispatchDto = {
        orderId: orderId,
        buyer: userId.toString(),
        buyerModel: order.userModel,
        seller: sellOrder.userId.toString(),
        sellerModel: sellOrder.userModel,
        deliveryAddress: {
          line1: deliveryAddress.line1 || '',
          line2: deliveryAddress.line2 || '',
          city: deliveryAddress.city || '',
          state: deliveryAddress.state || '',
          country: deliveryAddress.country || '',
          postalCode: deliveryAddress.postalCode || '',
        },
        sku: trade.symbol ?? trade.skuId ?? (product as any).sku ?? '',
        quantity: trade.quantity,
        price: trade.price,
      };

      const dispatch = await this.dispatchService.create(dispatchDto);

      // Update order to set dispatched: true
      const updatedOrder = await this.orderModel.findByIdAndUpdate(
        orderId,
        { dispatched: true },
        { new: true },
      );

      await this.setDealRoomDispatchCheckpoint(
        orderId,
        CoordinationChecklistStatus.PENDING,
        'Delivery tracking',
      );

      return {
        message: 'Order dispatched successfully',
        dispatch,
        order: updatedOrder,
      };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
      throw new BadRequestException(
        `Failed to dispatch order: ${error.message}`,
      );
    }
  }

  private async setDealRoomDispatchCheckpoint(
    buyOrderId: string,
    status: CoordinationChecklistStatus,
    assigneeLabel: string,
  ) {
    const room = await this.dealRoomModel.findOne({ buyOrderId }).exec();
    const item = room?.coordinationChecklist?.find(
      (checkpoint) => checkpoint.key === 'dispatch_coordinated',
    );
    if (!room || !item) return;

    item.status = status;
    item.assigneeLabel = assigneeLabel;
    item.updatedAt = new Date();
    await room.save();
  }

  @Get('trades')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getAllTrades() {
    return this.tradeModel.find().populate('buyOrderId sellOrderId').exec();
  }

  @Get('trades/product/:productId/:limit')
  async getTradesByProductIdWithLimit(
    @Param('productId') productId: string,
    @Param('limit') limit: string,
  ) {
    try {
      // Parse and validate limit parameter
      const limitNum = parseInt(limit, 10);
      if (isNaN(limitNum) || limitNum < 1) {
        throw new BadRequestException('Limit must be a positive number');
      }

      // Cap limit at 1000 to prevent excessive data retrieval
      const validLimit = Math.min(limitNum, 1000);

      // Build filter query for trades using productId directly
      const filter: any = { productId: new Types.ObjectId(productId) };

      // Get trades for this product
      const trades = await this.tradeModel
        .find(filter)
        .populate('buyOrderId', 'userId symbol')
        .populate('sellOrderId', 'userId symbol')
        .populate({ path: 'productId', select: 'name commodity', populate: { path: 'commodity', select: 'name' } })
        .sort({ createdAt: -1 })
        .limit(validLimit)
        .exec();

      // Calculate summary statistics
      const summary = trades.reduce(
        (acc, trade) => {
          const price = Number(trade.price);
          const quantity = Number(trade.quantity);

          if (isNaN(price) || isNaN(quantity) || price <= 0 || quantity <= 0) {
            return acc;
          }

          acc.totalVolume += quantity;
          acc.totalValue += price * quantity;
          acc.high = Math.max(acc.high, price);
          acc.low = acc.low === 0 ? price : Math.min(acc.low, price);
          return acc;
        },
        { totalVolume: 0, totalValue: 0, high: 0, low: 0 },
      );

      const averagePrice =
        summary.totalVolume > 0 ? summary.totalValue / summary.totalVolume : 0;

      return {
        trades: trades
          .filter((trade) => {
            const price = Number(trade.price);
            const quantity = Number(trade.quantity);
            const hasValidOrders = trade.buyOrderId && trade.sellOrderId;
            return (
              !isNaN(price) &&
              !isNaN(quantity) &&
              price > 0 &&
              quantity > 0 &&
              hasValidOrders
            );
          })
          .map((trade) => ({
            _id: trade._id,
            productId: trade.productId,
            symbol: (trade.buyOrderId as any)?.symbol || trade.symbol,
            buyOrderId: trade.buyOrderId?._id || trade.buyOrderId,
            sellOrderId: trade.sellOrderId?._id || trade.sellOrderId,
            buyUserId: (trade.buyOrderId as any)?.userId,
            sellUserId: (trade.sellOrderId as any)?.userId,
            price: Number(trade.price),
            quantity: Number(trade.quantity),
            value: Number(trade.price) * Number(trade.quantity),
            createdAt: (trade as any).createdAt,
          })),
        requestedLimit: limitNum,
        appliedLimit: validLimit,
        totalTrades: trades.length,
        summary: {
          totalVolume: summary.totalVolume,
          totalValue: Number(summary.totalValue.toFixed(2)),
          averagePrice: Number(averagePrice.toFixed(2)),
          priceRange: {
            high: summary.high,
            low: summary.low,
          },
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get trades for product ${productId}: ${error.message}`,
      );
    }
  }

  @Get('trades/product/:productId')
  async getTradesByProductId(
    @Param('productId') productId: string,
    @Query('limit') limit?: number,
    @Query('time') time?: string,
  ) {
    try {
      // Validate and sanitize limit parameter
      const limitNum = limit ? Math.min(Math.max(1, limit), 1000) : undefined;

      // Build filter query for trades using productId directly
      const filter: any = { productId: new Types.ObjectId(productId) };

      // Add time filter if provided
      if (time) {
        const validTimeRanges = ['1d', '1w', '1m', '3m', 'all'];
        if (!validTimeRanges.includes(time)) {
          throw new BadRequestException(
            `Invalid time range. Must be one of: ${validTimeRanges.join(', ')}`,
          );
        }

        if (time !== 'all') {
          const now = new Date();
          let startDate: Date;

          switch (time) {
            case '1d':
              startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
              break;
            case '1w':
              startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
              break;
            case '1m':
              startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
              break;
            case '3m':
              startDate = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
              break;
          }

          filter.createdAt = { $gte: startDate };
        }
      }

      // Get all trades for this product
      let query = this.tradeModel
        .find(filter)
        .populate('buyOrderId', 'userId symbol')
        .populate('sellOrderId', 'userId symbol')
        .populate({ path: 'productId', select: 'name commodity', populate: { path: 'commodity', select: 'name' } })
        .sort({ createdAt: -1 });

      // Apply limit if provided
      if (limitNum) {
        query = query.limit(limitNum);
      }

      const trades = await query.exec();

      // Calculate summary statistics
      const summary = trades.reduce(
        (acc, trade) => {
          // Validate trade data before calculations
          const price = Number(trade.price);
          const quantity = Number(trade.quantity);

          // Skip trades with invalid data
          if (isNaN(price) || isNaN(quantity) || price <= 0 || quantity <= 0) {
            console.warn(
              `Skipping invalid trade: price=${trade.price}, quantity=${trade.quantity}`,
            );
            return acc;
          }

          acc.totalVolume += quantity;
          acc.totalValue += price * quantity;
          acc.high = Math.max(acc.high, price);
          acc.low = acc.low === 0 ? price : Math.min(acc.low, price);
          return acc;
        },
        { totalVolume: 0, totalValue: 0, high: 0, low: 0 },
      );

      const averagePrice =
        summary.totalVolume > 0 ? summary.totalValue / summary.totalVolume : 0;

      return {
        trades: trades
          .filter((trade) => {
            // Filter out trades with invalid data or missing order references
            const price = Number(trade.price);
            const quantity = Number(trade.quantity);
            const hasValidOrders = trade.buyOrderId && trade.sellOrderId;
            return (
              !isNaN(price) &&
              !isNaN(quantity) &&
              price > 0 &&
              quantity > 0 &&
              hasValidOrders
            );
          })
          .map((trade) => ({
            _id: trade._id,
            productId: trade.productId,
            symbol: (trade.buyOrderId as any)?.symbol || trade.symbol,
            buyOrderId: trade.buyOrderId?._id || trade.buyOrderId,
            sellOrderId: trade.sellOrderId?._id || trade.sellOrderId,
            buyUserId: (trade.buyOrderId as any)?.userId,
            sellUserId: (trade.sellOrderId as any)?.userId,
            price: Number(trade.price),
            quantity: Number(trade.quantity),
            value: Number(trade.price) * Number(trade.quantity),
            createdAt: (trade as any).createdAt,
          })),
        totalTrades: trades.length,
        summary: {
          totalVolume: summary.totalVolume,
          totalValue: Number(summary.totalValue.toFixed(2)),
          averagePrice: Number(averagePrice.toFixed(2)),
          priceRange: {
            high: summary.high,
            low: summary.low,
          },
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get trades for product ${productId}: ${error.message}`,
      );
    }
  }

  @Get('trades/:symbol')
  async getTradesBySymbol(
    @Param('symbol') symbol: string,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('minPrice') minPrice?: number,
    @Query('maxPrice') maxPrice?: number,
  ) {
    try {
      // Validate and sanitize parameters
      const pageNum = Math.max(1, page);
      const limitNum = Math.min(Math.max(1, limit), 500);
      const skip = (pageNum - 1) * limitNum;

      // Validate price parameters
      const validMinPrice =
        minPrice !== undefined && !isNaN(minPrice) && minPrice >= 0
          ? minPrice
          : undefined;
      const validMaxPrice =
        maxPrice !== undefined && !isNaN(maxPrice) && maxPrice >= 0
          ? maxPrice
          : undefined;

      // Get orders for this symbol first
      const orders = await this.orderModel.find({ symbol }).exec();

      if (orders.length === 0) {
        // Return empty result if no orders exist for this symbol
        return {
          trades: [],
          pagination: {
            currentPage: pageNum,
            totalPages: 0,
            totalTrades: 0,
            hasNext: false,
            hasPrev: false,
          },
          summary: {
            totalVolume: 0,
            totalValue: 0,
            averagePrice: 0,
            priceRange: { high: 0, low: 0 },
          },
        };
      }

      const orderIds = orders.map((o) => o._id);

      // Build filter query for trades
      const filter: any = {
        $or: [
          { buyOrderId: { $in: orderIds } },
          { sellOrderId: { $in: orderIds } },
        ],
      };

      // Add date filters
      if (startDate || endDate) {
        filter.createdAt = {};
        if (startDate) filter.createdAt.$gte = new Date(startDate);
        if (endDate) filter.createdAt.$lte = new Date(endDate);
      }

      // Add price filters
      if (validMinPrice !== undefined || validMaxPrice !== undefined) {
        filter.price = {};
        if (validMinPrice !== undefined) filter.price.$gte = validMinPrice;
        if (validMaxPrice !== undefined) filter.price.$lte = validMaxPrice;
      }

      // Get trades with pagination
      const [trades, totalTrades] = await Promise.all([
        this.tradeModel
          .find(filter)
          .populate('buyOrderId', 'userId')
          .populate('sellOrderId', 'userId')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limitNum)
          .exec(),
        this.tradeModel.countDocuments(filter),
      ]);

      // Calculate summary statistics
      const allTrades = await this.tradeModel.find(filter).exec();
      const summary = allTrades.reduce(
        (acc, trade) => {
          // Validate trade data before calculations
          const price = Number(trade.price);
          const quantity = Number(trade.quantity);

          // Skip trades with invalid data
          if (isNaN(price) || isNaN(quantity) || price <= 0 || quantity <= 0) {
            console.warn(
              `Skipping invalid trade: price=${trade.price}, quantity=${trade.quantity}`,
            );
            return acc;
          }

          acc.totalVolume += quantity;
          acc.totalValue += price * quantity;
          acc.high = Math.max(acc.high, price);
          acc.low = acc.low === 0 ? price : Math.min(acc.low, price);
          return acc;
        },
        { totalVolume: 0, totalValue: 0, high: 0, low: 0 },
      );

      const totalPages = Math.ceil(totalTrades / limitNum);
      const averagePrice =
        summary.totalVolume > 0 ? summary.totalValue / summary.totalVolume : 0;

      return {
        trades: trades
          .filter((trade) => {
            // Filter out trades with invalid data or missing order references
            const price = Number(trade.price);
            const quantity = Number(trade.quantity);
            const hasValidOrders = trade.buyOrderId && trade.sellOrderId;
            return (
              !isNaN(price) &&
              !isNaN(quantity) &&
              price > 0 &&
              quantity > 0 &&
              hasValidOrders
            );
          })
          .map((trade) => ({
            _id: trade._id,
            symbol,
            buyOrderId: trade.buyOrderId?._id || trade.buyOrderId,
            sellOrderId: trade.sellOrderId?._id || trade.sellOrderId,
            buyUserId: (trade.buyOrderId as any)?.userId,
            sellUserId: (trade.sellOrderId as any)?.userId,
            price: Number(trade.price),
            quantity: Number(trade.quantity),
            value: Number(trade.price) * Number(trade.quantity),
            createdAt: (trade as any).createdAt,
          })),
        pagination: {
          currentPage: pageNum,
          totalPages,
          totalTrades,
          hasNext: pageNum < totalPages,
          hasPrev: pageNum > 1,
        },
        summary: {
          totalVolume: summary.totalVolume,
          totalValue: Number(summary.totalValue.toFixed(2)),
          averagePrice: Number(averagePrice.toFixed(2)),
          priceRange: {
            high: summary.high,
            low: summary.low,
          },
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get trades for ${symbol}: ${error.message}`,
      );
    }
  }

  @Get('my/:productId/:limit')
  @UseGuards(JwtAuthGuard)
  async getMyOrdersWithLimit(
    @Param('productId') productId: string,
    @Param('limit') limit: string,
    @Request() req,
  ) {
    try {
      // Extract user ID from JWT token
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;

      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }

      // Parse and validate limit parameter
      const limitNum = parseInt(limit, 10);
      if (isNaN(limitNum) || limitNum < 1) {
        throw new BadRequestException('Limit must be a positive number');
      }

      // Cap limit at 1000 to prevent excessive data retrieval
      const validLimit = Math.min(limitNum, 1000);

      // Build filter query
      const filter: any = {
        userId: new Types.ObjectId(userId.toString()),
        productId: new Types.ObjectId(productId),
      };

      // Get orders
      const orders = await this.orderModel
        .find(filter)
        .populate({ path: 'productId', select: 'name category commodity', populate: { path: 'commodity', select: 'name' } })
        .sort({ createdAt: -1 })
        .limit(validLimit)
        .exec();

      return {
        orders: orders.map((order) => ({
          ...order.toObject(),
          filledQuantity: order.filledQuantity || 0,
          remainingQuantity:
            order.remainingQuantity ??
            order.quantity - (order.filledQuantity || 0),
        })),
        requestedLimit: limitNum,
        appliedLimit: validLimit,
        totalReturned: orders.length,
        productId,
        userId: userId.toString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get user orders: ${error.message}`,
      );
    }
  }

  @Get('my/sold')
  @UseGuards(JwtAuthGuard)
  async getMySoldOrders(@Request() req, @Query('limit') limit: number = 50) {
    try {
      // Extract user ID from JWT token
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;

      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }

      // Validate and sanitize limit parameter
      const limitNum = Math.min(Math.max(1, limit), 200);

      // Build filter query for FILLED SELL orders
      const filter: any = {
        userId: new Types.ObjectId(userId.toString()),
        side: 'SELL',
        status: 'FILLED',
      };

      // Get orders with populated details
      const orders = await this.orderModel
        .find(filter)
        .populate({ path: 'productId', select: 'name category images commodity', populate: { path: 'commodity', select: 'name' } })
        .sort({ createdAt: -1 })
        .limit(limitNum)
        .exec();

      return {
        orders: orders.map((order) => ({
          ...order.toObject(),
          filledQuantity: order.filledQuantity || 0,
          remainingQuantity:
            order.remainingQuantity ??
            order.quantity - (order.filledQuantity || 0),
        })),
        totalReturned: orders.length,
        limit: limitNum,
        userId: userId.toString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get sold orders: ${error.message}`,
      );
    }
  }

  @Get('my/all')
  @UseGuards(JwtAuthGuard)
  async getMyAllOrders(
    @Request() req,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('symbol') symbol?: string,
    @Query('status') status?: string,
    @Query('side') side?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    try {
      // Extract user ID from JWT token
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;

      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }

      // Validate and sanitize parameters
      const pageNum = Math.max(1, page);
      const limitNum = Math.min(Math.max(1, limit), 200);
      const skip = (pageNum - 1) * limitNum;

      // Build filter query
      const filter: any = { userId: new Types.ObjectId(userId.toString()) };
      if (symbol) filter.symbol = symbol;
      if (status) filter.status = status;
      if (side) filter.side = side;
      if (startDate || endDate) {
        filter.createdAt = {};
        if (startDate) filter.createdAt.$gte = new Date(startDate);
        if (endDate) filter.createdAt.$lte = new Date(endDate);
      }

      await this.orderBrokerService.expireStaleAssignments({
        userId: new Types.ObjectId(userId.toString()),
        status: { $in: ['OPEN', 'PARTIALLY_FILLED', 'FILLED'] },
      });

      // Get orders with pagination
      const [orders, totalOrders] = await Promise.all([
        this.orderModel
          .find(filter)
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
          .populate('brokerId', 'name fullName companyName email phone')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limitNum)
          .exec(),
        this.orderModel.countDocuments(filter),
      ]);

      const orderIds = orders.map((order) => order._id);
      const packagingByOrderId = new Map<string, any>();

      if (orderIds.length > 0) {
        const packagingRows = await this.orderModel.aggregate([
          { $match: { _id: { $in: orderIds } } },
          {
            $lookup: {
              from: 'products',
              localField: 'productId',
              foreignField: '_id',
              as: 'product',
            },
          },
          { $unwind: { path: '$product', preserveNullAndEmptyArrays: true } },
          {
            $lookup: {
              from: 'commodities',
              localField: 'product.commodity',
              foreignField: '_id',
              as: 'commodityDoc',
            },
          },
          {
            $lookup: {
              from: 'productattributes',
              localField: 'product.packagingUnit',
              foreignField: '_id',
              as: 'packagingUnit',
            },
          },
          {
            $project: {
              _id: 1,
              productId: {
                _id: '$product._id',
                name: {
                  $ifNull: [
                    { $arrayElemAt: ['$commodityDoc.name', 0] },
                    '$product.name',
                  ],
                },
                category: '$product.category',
                images: '$product.images',
                commodity: { $arrayElemAt: ['$commodityDoc', 0] },
                packagingUnit: { $arrayElemAt: ['$packagingUnit', 0] },
              },
              packagingUnit: { $arrayElemAt: ['$packagingUnit', 0] },
            },
          },
        ]);

        packagingRows.forEach((row) => {
          packagingByOrderId.set(String(row._id), row);
        });
      }

      const totalPages = Math.ceil(totalOrders / limitNum);

      return {
        orders: orders.map((order) => {
          const obj = order.toObject() as any;
          const packagingRow = packagingByOrderId.get(String(order._id));
          if (
            packagingRow?.productId &&
            (!obj.productId ||
              typeof obj.productId !== 'object' ||
              !obj.productId?.packagingUnit?.name)
          ) {
            obj.productId = packagingRow.productId;
          }

          const packaging =
            (obj.productId?.packagingUnit?.name
              ? obj.productId.packagingUnit
              : null) ||
            packagingRow?.packagingUnit ||
            null;
          const packagingLabel =
            packaging?.defaultQuantity != null && packaging?.name
              ? `${packaging.defaultQuantity}/${packaging.name}`
              : 'kg';

          return {
            ...obj,
            filledQuantity: order.filledQuantity || 0,
            remainingQuantity:
              order.remainingQuantity ??
              order.quantity - (order.filledQuantity || 0),
            packaging: packaging
              ? {
                  name: packaging.name ?? '',
                  value: packaging.value ?? '',
                  type: packaging.type ?? 'packaging',
                  defaultQuantity: packaging.defaultQuantity ?? null,
                }
              : null,
            quantityDetails: {
              value: order.quantity ?? 0,
              unit: packaging?.name ?? 'kg',
              packagingLabel,
            },
          };
        }),
        pagination: {
          currentPage: pageNum,
          totalPages,
          totalOrders,
          hasNext: pageNum < totalPages,
          hasPrev: pageNum > 1,
        },
        userId: userId.toString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get user orders: ${error.message}`,
      );
    }
  }

  @Get('my')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getMyOrders(
    @Query('userId') userId: string,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('symbol') symbol?: string,
    @Query('status') status?: string,
    @Query('side') side?: string,
  ) {
    if (!userId) {
      throw new BadRequestException('userId parameter is required');
    }

    try {
      // Validate and sanitize parameters
      const pageNum = Math.max(1, page);
      const limitNum = Math.min(Math.max(1, limit), 200);
      const skip = (pageNum - 1) * limitNum;

      // Build filter query
      const filter: any = { userId: new Types.ObjectId(userId) };
      if (symbol) filter.symbol = symbol;
      if (status) filter.status = status;
      if (side) filter.side = side;
      // Get orders with pagination
      const [orders, totalOrders] = await Promise.all([
        this.orderModel
          .find(filter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limitNum)
          .exec(),
        this.orderModel.countDocuments(filter),
      ]);

      const totalPages = Math.ceil(totalOrders / limitNum);

      return {
        orders: orders.map((order) => ({
          ...order.toObject(),
          filledQuantity: order.filledQuantity || 0,
          remainingQuantity:
            order.remainingQuantity ??
            order.quantity - (order.filledQuantity || 0),
        })),
        pagination: {
          currentPage: pageNum,
          totalPages,
          totalOrders,
          hasNext: pageNum < totalPages,
          hasPrev: pageNum > 1,
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get user orders: ${error.message}`,
      );
    }
  }

  @Get('users/:userId/orders')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getUserOrders(
    @Param('userId') userId: string,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('symbol') symbol?: string,
    @Query('status') status?: string,
    @Query('side') side?: string,
  ) {
    try {
      const pageNum = Math.max(1, page);
      const limitNum = Math.min(Math.max(1, limit), 100);
      const skip = (pageNum - 1) * limitNum;

      // Convert userId string to ObjectId for proper database matching
      const filter: any = { userId: new Types.ObjectId(userId) };
      if (symbol) filter.symbol = symbol;
      if (status) filter.status = status;
      if (side) filter.side = side;

      const orders = await this.orderModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum)
        .populate({
          path: 'productId',
          select: 'name category packagingUnit',
          populate: {
            path: 'packagingUnit',
            select: 'name defaultQuantity type value',
          },
        })
        .exec();

      return orders.map((order) => ({
        ...order.toObject(),
        filledQuantity: order.filledQuantity || 0,
        remainingQuantity:
          order.remainingQuantity ??
          order.quantity - (order.filledQuantity || 0),
      }));
    } catch (error) {
      throw new BadRequestException(
        `Failed to get user orders: ${error.message}`,
      );
    }
  }

  @Get('orderbook/:symbol')
  async getOrderBook(
    @Param('symbol') symbol: string,
    @Query('depth') depth: number = 20,
  ) {
    try {
      // Validate depth parameter
      const maxDepth = Math.min(Math.max(1, depth), 100);

      // Get buy orders (sorted by highest price first)
      const buyOrders = await this.orderModel
        .find({
          symbol,
          side: 'BUY',
          status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
        })
        .sort({ price: -1, createdAt: 1 })
        .limit(maxDepth)
        .select(
          'price quantity filledQuantity remainingQuantity createdAt userId',
        )
        .exec();

      // Get sell orders (sorted by lowest price first)
      const sellOrders = await this.orderModel
        .find({
          symbol,
          side: 'SELL',
          status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
        })
        .sort({ price: 1, createdAt: 1 })
        .limit(maxDepth)
        .select(
          'price quantity filledQuantity remainingQuantity createdAt userId',
        )
        .exec();

      // Group orders by price level and calculate cumulative quantities
      const groupOrdersByPrice = (
        orders: any[],
        isDescending: boolean = false,
      ) => {
        const grouped = orders.reduce((acc, order) => {
          const price = order.price;
          // Calculate remaining quantity (use remainingQuantity if available, otherwise calculate it)
          const remainingQty =
            order.remainingQuantity ??
            order.quantity - (order.filledQuantity || 0);

          // Only include orders with remaining quantity > 0
          if (remainingQty > 0) {
            if (!acc[price]) {
              acc[price] = { price, quantity: 0, count: 0 };
            }
            acc[price].quantity += remainingQty;
            acc[price].count += 1;
          }
          return acc;
        }, {});

        const result = Object.values(grouped) as Array<{
          price: number;
          quantity: number;
          count: number;
        }>;

        // Sort by price (ascending for asks, descending for bids)
        result.sort((a, b) =>
          isDescending ? b.price - a.price : a.price - b.price,
        );

        // Add cumulative quantities
        let cumulative = 0;
        return result.map((level) => {
          cumulative += level.quantity;
          return {
            ...level,
            cumulative,
          };
        });
      };

      const bids = groupOrdersByPrice(buyOrders, true);
      const asks = groupOrdersByPrice(sellOrders, false);

      // Calculate spread
      const bestBid = bids.length > 0 ? bids[0].price : 0;
      const bestAsk = asks.length > 0 ? asks[0].price : 0;
      const spread =
        bestAsk > 0 && bestBid > 0
          ? {
              absolute: Number((bestAsk - bestBid).toFixed(2)),
              percentage: Number(
                (((bestAsk - bestBid) / bestAsk) * 100).toFixed(2),
              ),
            }
          : undefined;

      return {
        symbol,
        bids,
        asks,
        spread,
        lastUpdate: new Date().toISOString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get order book for ${symbol}: ${error.message}`,
      );
    }
  }

  @Get(':id/activity')
  @UseGuards(JwtUserAuthGuard)
  async getOrderActivity(@Param('id') orderId: string, @Request() req) {
    try {
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;

      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }

      if (!Types.ObjectId.isValid(orderId)) {
        throw new BadRequestException('Invalid order ID');
      }

      const order = await this.orderModel.findById(orderId).select('userId').lean();
      if (!order) {
        throw new NotFoundException('Order not found');
      }

      if (order.userId?.toString() !== userId.toString()) {
        throw new BadRequestException('You can only view your own orders');
      }

      const activity = await this.matchingService.getOrderActivity(orderId);
      return { orderId, activity };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
      throw new BadRequestException(
        `Failed to get order activity: ${error.message}`,
      );
    }
  }

  @Post('pause/:id')
  @UseGuards(JwtUserAuthGuard)
  async pauseOrderByPath(@Param('id') orderId: string, @Request() req) {
    return this.pauseOrder(orderId, req);
  }

  @Post('resume/:id')
  @UseGuards(JwtUserAuthGuard)
  async resumeOrderByPath(@Param('id') orderId: string, @Request() req) {
    return this.resumeOrder(orderId, req);
  }

  @Post('withdraw/:id')
  @UseGuards(JwtUserAuthGuard)
  async withdrawOrderByPath(@Param('id') orderId: string, @Request() req) {
    return this.withdrawOrder(orderId, req);
  }

  @Get('market-stats')
  async getAllMarketStatistics() {
    try {
      // Get all unique symbols from trades
      const symbols = await this.tradeModel.distinct('symbol');

      // Get statistics for each symbol
      const allStats = await Promise.all(
        symbols.map(async (symbol) => {
          // Get productId from symbol (you might need to adjust this based on your symbol format)
          const product =
            await this.productMarketService.getProductBySymbol(symbol);
          const productId = product ? product._id.toString() : null;

          if (productId) {
            return this.getMarketStatistics(productId);
          }
          return null;
        }),
      );

      // Filter out null results
      return allStats.filter((stat) => stat !== null);
    } catch (error) {
      throw new BadRequestException(
        `Failed to get all market statistics: ${error.message}`,
      );
    }
  }

  @Get(':id')
  @UseGuards(JwtUserAuthGuard)
  async getOrderById(@Param('id') orderId: string, @Request() req) {
    try {
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;

      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }

      if (!Types.ObjectId.isValid(orderId)) {
        throw new BadRequestException('Invalid order ID');
      }

      const order = await this.orderModel
        .findById(orderId)
        .select(
          '_id userId side status orderType price filledQuantity quantity remainingQuantity symbol createdAt updatedAt productId location deliveryAddressId',
        )
        .lean()
        .exec();

      if (!order) {
        throw new NotFoundException('Order not found');
      }

      if (order.userId?.toString() !== userId.toString()) {
        throw new BadRequestException('You can only view your own orders');
      }

      let deliveryAddress: {
        line1?: string;
        line2?: string;
        city?: string;
        state?: string;
        country?: string;
        postalCode?: string;
        label?: string;
      } | null = null;

      if (order.deliveryAddressId) {
        try {
          const address = await this.userAddressesService.getById(
            userId.toString(),
            order.deliveryAddressId.toString(),
          );
          deliveryAddress = {
            line1: address.line1 || '',
            line2: address.line2 || '',
            city: address.city || '',
            state: address.state || '',
            country: address.country || '',
            postalCode: address.postalCode || '',
            label: (address as any).label || (address as any).name || '',
          };
        } catch {
          deliveryAddress = null;
        }
      }

      return {
        ...order,
        deliveryAddress,
      };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
      throw new BadRequestException(`Failed to get order: ${error.message}`);
    }
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async updateOrder(
    @Param('id') orderId: string,
    @Body() updateOrderDto: UpdateOrderDto,
    @Query('userId') userId?: string,
  ) {
    try {
      return await this.matchingService.updateOrder(
        orderId,
        updateOrderDto,
        userId,
      );
    } catch (error) {
      throw new BadRequestException(`Failed to update order: ${error.message}`);
    }
  }

  @Post(':id/pause')
  @UseGuards(JwtUserAuthGuard)
  async pauseOrder(@Param('id') orderId: string, @Request() req) {
    try {
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }
      return await this.matchingService.pauseOrder(orderId, userId.toString());
    } catch (error) {
      throw new BadRequestException(`Failed to pause order: ${error.message}`);
    }
  }

  @Post(':id/resume')
  @UseGuards(JwtUserAuthGuard)
  async resumeOrder(@Param('id') orderId: string, @Request() req) {
    try {
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }
      return await this.matchingService.resumeOrder(orderId, userId.toString());
    } catch (error) {
      throw new BadRequestException(`Failed to resume order: ${error.message}`);
    }
  }

  @Post(':id/withdraw')
  @UseGuards(JwtUserAuthGuard)
  async withdrawOrder(@Param('id') orderId: string, @Request() req) {
    try {
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }
      return await this.matchingService.withdrawOrder(
        orderId,
        userId.toString(),
      );
    } catch (error) {
      throw new BadRequestException(
        `Failed to withdraw order: ${error.message}`,
      );
    }
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async cancelOrder(@Param('id') orderId: string) {
    try {
      return await this.matchingService.cancelOrder(orderId);
    } catch (error) {
      throw new BadRequestException(`Failed to cancel order: ${error.message}`);
    }
  }

  @Get('stats/:symbol')
  async getMarketStats(@Param('symbol') symbol: string) {
    try {
      const now = new Date();
      const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      // Get trades from last 24 hours
      const orders = await this.orderModel.find({ symbol }).exec();
      const orderIds = orders.map((o) => o._id);

      const recentTrades = await this.tradeModel
        .find({
          $or: [
            { buyOrderId: { $in: orderIds } },
            { sellOrderId: { $in: orderIds } },
          ],
          createdAt: { $gte: twentyFourHoursAgo },
        })
        .populate('buyOrderId sellOrderId')
        .sort({ createdAt: -1 })
        .exec();

      // Get current open orders for spread calculation
      const buyOrders = await this.orderModel
        .find({ symbol, side: 'BUY', status: 'OPEN' })
        .sort({ price: -1 })
        .limit(1)
        .exec();

      const sellOrders = await this.orderModel
        .find({ symbol, side: 'SELL', status: 'OPEN' })
        .sort({ price: 1 })
        .limit(1)
        .exec();

      // Calculate statistics
      let totalVolume = 0;
      let totalValue = 0;
      let high = 0;
      let low = Infinity;
      let lastPrice = 0;
      let firstPrice = 0;

      if (recentTrades.length > 0) {
        // Calculate volume and value
        recentTrades.forEach((trade) => {
          totalVolume += trade.quantity;
          totalValue += trade.price * trade.quantity;
          high = Math.max(high, trade.price);
          low = Math.min(low, trade.price);
        });

        // Get first and last prices for change calculation
        lastPrice = recentTrades[0].price; // Most recent trade
        firstPrice = recentTrades[recentTrades.length - 1].price; // Oldest trade

        if (low === Infinity) low = 0;
      }

      // Calculate weighted average price
      const weightedAvgPrice = totalVolume > 0 ? totalValue / totalVolume : 0;

      // Calculate price change
      const priceChange = firstPrice > 0 ? lastPrice - firstPrice : 0;
      const priceChangePercent =
        firstPrice > 0 ? (priceChange / firstPrice) * 100 : 0;

      // Current spread
      const bestBid = buyOrders.length > 0 ? buyOrders[0].price : 0;
      const bestAsk = sellOrders.length > 0 ? sellOrders[0].price : 0;
      const spread = bestAsk > 0 && bestBid > 0 ? bestAsk - bestBid : 0;
      const spreadPercent = bestAsk > 0 ? (spread / bestAsk) * 100 : 0;

      return {
        symbol,
        timestamp: now.toISOString(),
        period: '24h',
        statistics: {
          lastPrice,
          priceChange,
          priceChangePercent: Number(priceChangePercent.toFixed(2)),
          high,
          low,
          volume: totalVolume,
          value: Number(totalValue.toFixed(2)),
          weightedAvgPrice: Number(weightedAvgPrice.toFixed(2)),
          tradeCount: recentTrades.length,
        },
        orderBook: {
          bestBid,
          bestAsk,
          spread: Number(spread.toFixed(2)),
          spreadPercent: Number(spreadPercent.toFixed(2)),
        },
        openOrders: {
          totalBuyOrders: await this.orderModel.countDocuments({
            symbol,
            side: 'BUY',
            status: 'OPEN',
          }),
          totalSellOrders: await this.orderModel.countDocuments({
            symbol,
            side: 'SELL',
            status: 'OPEN',
          }),
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get market stats for ${symbol}: ${error.message}`,
      );
    }
  }

  @Post('mock')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async generateMockData(
    @Body()
    mockDto: {
      symbol: string;
      orderCount: number;
      tradeCount: number;
      priceRange: { min: number; max: number };
    },
  ) {
    try {
      const { symbol, orderCount, tradeCount, priceRange } = mockDto;

      // Validate inputs
      if (!symbol || orderCount < 1 || tradeCount < 0) {
        throw new BadRequestException('Invalid mock data parameters');
      }

      const createdOrders = [];
      const createdTrades = [];

      // Generate random orders
      for (let i = 0; i < orderCount; i++) {
        const side = Math.random() > 0.5 ? 'BUY' : 'SELL';
        const price = Number(
          (
            Math.random() * (priceRange.max - priceRange.min) +
            priceRange.min
          ).toFixed(2),
        );
        const quantity = Math.floor(Math.random() * 100) + 1;

        const order = await this.orderModel.create({
          userId: `507f1f77bcf86cd79943${i.toString().padStart(4, '0')}`,
          productId: '507f1f77bcf86cd799439011',
          symbol,
          side,
          orderType: 'LIMIT',
          price,
          quantity,
          status: 'OPEN',
        });

        createdOrders.push(order);
      }

      // Generate random trades if requested
      for (let i = 0; i < tradeCount; i++) {
        const price = Number(
          (
            Math.random() * (priceRange.max - priceRange.min) +
            priceRange.min
          ).toFixed(2),
        );
        const quantity = Math.floor(Math.random() * 50) + 1;

        // Create mock orders for the trade
        const buyOrder =
          createdOrders.find((o) => o.side === 'BUY') || createdOrders[0];
        const sellOrder =
          createdOrders.find((o) => o.side === 'SELL') || createdOrders[1];

        if (buyOrder && sellOrder) {
          const trade = await this.tradeModel.create({
            buyOrderId: buyOrder._id,
            sellOrderId: sellOrder._id,
            price,
            quantity,
          });

          createdTrades.push(trade);
        }
      }

      return {
        message: 'Mock data generated successfully',
        data: {
          symbol,
          ordersCreated: createdOrders.length,
          tradesCreated: createdTrades.length,
          priceRange,
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to generate mock data: ${error.message}`,
      );
    }
  }

  @Get('products/:productId/listings')
  async getProductListings(@Param('productId') productId: string) {
    try {
      return await this.productMarketService.getAvailableListingsForProduct(
        productId,
      );
    } catch (error) {
      throw new BadRequestException(
        `Failed to get product listings: ${error.message}`,
      );
    }
  }

  @Get('products/:productId/symbol')
  async getProductSymbol(@Param('productId') productId: string) {
    try {
      const symbol =
        await this.productMarketService.generateProductSymbol(productId);
      return { symbol };
    } catch (error) {
      throw new BadRequestException(
        `Failed to generate symbol: ${error.message}`,
      );
    }
  }

  @Post('cleanup-duplicate-trades')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async cleanupDuplicateTrades() {
    try {
      console.log('Starting duplicate trades cleanup...');

      // Find and remove duplicate trades
      const duplicates = await this.tradeModel.aggregate([
        {
          $group: {
            _id: {
              buyOrderId: '$buyOrderId',
              sellOrderId: '$sellOrderId',
              price: '$price',
              quantity: '$quantity',
              symbol: '$symbol',
            },
            duplicateIds: { $addToSet: '$_id' },
            count: { $sum: 1 },
          },
        },
        {
          $match: { count: { $gt: 1 } },
        },
      ]);

      let totalRemoved = 0;
      for (const duplicate of duplicates) {
        // Keep the first trade, remove the rest
        const idsToRemove = duplicate.duplicateIds.slice(1);
        await this.tradeModel.deleteMany({
          _id: { $in: idsToRemove },
        });
        totalRemoved += idsToRemove.length;
        console.log(`Removed ${idsToRemove.length} duplicates for trade group`);
      }

      console.log(
        `Cleanup completed! Removed ${totalRemoved} duplicate trades.`,
      );
      return {
        success: true,
        message: `Cleanup completed! Removed ${totalRemoved} duplicate trades.`,
        duplicateGroups: duplicates.length,
        totalRemoved,
      };
    } catch (error) {
      console.error('Error during cleanup:', error);
      throw new BadRequestException(`Cleanup failed: ${error.message}`);
    }
  }

  @Post('emergency-stop-matching')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async emergencyStopMatching() {
    try {
      (this.matchingService as any).matchingEnabled = false;
      return {
        success: true,
        message: 'Matching engine stopped - no new trades will be created',
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to stop matching: ${error.message}`,
      );
    }
  }

  @Post('enable-matching')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async enableMatching() {
    try {
      (this.matchingService as any).matchingEnabled = true;
      return {
        success: true,
        message: 'Matching engine enabled',
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to enable matching: ${error.message}`,
      );
    }
  }

  @Get('debug/redis-orders/:symbol')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getRedisOrders(@Param('symbol') symbol: string) {
    try {
      const buyOrders = await OrderBookManager.getAllOrders(symbol, 'BUY');
      const sellOrders = await OrderBookManager.getAllOrders(symbol, 'SELL');

      return {
        symbol,
        buyOrders: buyOrders || [],
        sellOrders: sellOrders || [],
        totalBuyOrders: buyOrders?.length || 0,
        totalSellOrders: sellOrders?.length || 0,
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get Redis orders: ${error.message}`,
      );
    }
  }

  @Post('debug/force-match/:symbol')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async forceMatch(@Param('symbol') symbol: string) {
    try {
      await (this.matchingService as any).match(symbol);
      return {
        success: true,
        message: `Forced matching for symbol ${symbol}`,
      };
    } catch (error) {
      throw new BadRequestException(`Failed to force match: ${error.message}`);
    }
  }

  @Get('debug/matching-status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getMatchingStatus() {
    try {
      const isEnabled = (this.matchingService as any).matchingEnabled;
      return {
        success: true,
        matchingEnabled: isEnabled,
        message: `Matching engine is ${isEnabled ? 'enabled' : 'disabled'}`,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message,
      };
    }
  }

  @Get('debug/redis-orderbook/:symbol')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getRedisOrderbook(@Param('symbol') symbol: string) {
    try {
      const buyOrders = await OrderBookManager.getAllOrders(symbol, 'BUY');
      const sellOrders = await OrderBookManager.getAllOrders(symbol, 'SELL');

      return {
        success: true,
        symbol,
        redis: {
          buyOrders: buyOrders.length,
          sellOrders: sellOrders.length,
          topBuy: buyOrders[0] || null,
          topSell: sellOrders[0] || null,
        },
        orders: {
          buy: buyOrders,
          sell: sellOrders,
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get Redis orderbook: ${error.message}`,
      );
    }
  }

  @Post('debug/clean-redis/:symbol')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async cleanRedisOrderbook(@Param('symbol') symbol: string) {
    try {
      // Get all orders from MongoDB that are still OPEN
      const openOrders = await this.orderModel.find({
        symbol,
        status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
      });

      // Clear Redis orderbook completely
      const buyKey = OrderBookManager.getBuyKey(symbol);
      const sellKey = OrderBookManager.getSellKey(symbol);

      // Clear Redis keys (assuming we have access to redis client)
      // For now, let's get all orders and remove them one by one
      const buyOrders = await OrderBookManager.getAllOrders(symbol, 'BUY');
      const sellOrders = await OrderBookManager.getAllOrders(symbol, 'SELL');

      // Remove all orders from Redis
      for (const order of buyOrders) {
        await OrderBookManager.removeOrder(order);
      }
      for (const order of sellOrders) {
        await OrderBookManager.removeOrder(order);
      }

      // Re-add only the OPEN orders from MongoDB
      for (const order of openOrders) {
        await OrderBookManager.addOrder({
          ...order.toObject(),
          symbol: order.symbol,
        });
      }

      return {
        success: true,
        message: `Cleaned Redis orderbook for ${symbol}`,
        removed: buyOrders.length + sellOrders.length,
        readded: openOrders.length,
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to clean Redis orderbook: ${error.message}`,
      );
    }
  }

  @Post('debug/sync-all-redis')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async syncAllRedisOrderbooks() {
    try {
      console.log('🔄 SYNCING ALL REDIS ORDERBOOKS WITH MONGODB...');

      // Get all unique symbols from MongoDB orders
      const symbols = await this.orderModel.distinct('symbol');
      console.log(`Found ${symbols.length} unique symbols to sync`);

      const results = [];
      let totalRemoved = 0;
      let totalReadded = 0;
      let successCount = 0;
      let failedCount = 0;

      // Sync each symbol
      for (const symbol of symbols) {
        try {
          console.log(`Syncing symbol: ${symbol}`);

          // Get all orders from MongoDB that are still OPEN
          const openOrders = await this.orderModel.find({
            symbol,
            status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
          });

          // Get all orders from Redis
          const buyOrders = await OrderBookManager.getAllOrders(symbol, 'BUY');
          const sellOrders = await OrderBookManager.getAllOrders(
            symbol,
            'SELL',
          );

          // Remove all orders from Redis
          for (const order of buyOrders) {
            await OrderBookManager.removeOrder(order);
          }
          for (const order of sellOrders) {
            await OrderBookManager.removeOrder(order);
          }

          // Re-add only the OPEN orders from MongoDB
          for (const order of openOrders) {
            await OrderBookManager.addOrder({
              ...order.toObject(),
              symbol: order.symbol,
            });
          }

          const removed = buyOrders.length + sellOrders.length;
          const readded = openOrders.length;

          totalRemoved += removed;
          totalReadded += readded;
          successCount++;

          results.push({
            symbol,
            success: true,
            removed,
            readded,
          });

          console.log(
            `✅ Synced ${symbol}: removed ${removed}, readded ${readded}`,
          );
        } catch (error) {
          failedCount++;
          results.push({
            symbol,
            success: false,
            error: error.message,
          });
          console.error(`❌ Failed to sync ${symbol}:`, error.message);
        }
      }

      return {
        success: true,
        message: 'Redis orderbook sync completed for all products',
        summary: {
          totalSymbols: symbols.length,
          successCount,
          failedCount,
          totalRemoved,
          totalReadded,
        },
        details: results,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to sync all Redis orderbooks: ${error.message}`,
      );
    }
  }

  @Post('debug/flush-redis')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async flushRedis() {
    try {
      console.log('🧹 FLUSHING ENTIRE REDIS DATABASE...');

      // Get Redis client from OrderBookManager
      const redis = OrderBookManager.getRedisClient();

      // Get database info before flush
      const dbSizeBefore = await redis.dbsize();
      console.log(`Redis DB size before flush: ${dbSizeBefore} keys`);

      // Flush all keys in current database
      await redis.flushdb();

      // Verify flush
      const dbSizeAfter = await redis.dbsize();
      console.log(`Redis DB size after flush: ${dbSizeAfter} keys`);

      return {
        message: 'Redis database flushed successfully',
        keysBefore: dbSizeBefore,
        keysAfter: dbSizeAfter,
        cleared: dbSizeBefore - dbSizeAfter,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to flush Redis database: ${error.message}`,
      );
    }
  }

  @Post('debug/flush-redis-all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async flushRedisAll() {
    try {
      console.log('🚨 FLUSHING ALL REDIS DATABASES...');

      // Get Redis client from OrderBookManager
      const redis = OrderBookManager.getRedisClient();

      // Get info about all databases
      const info = await redis.info('keyspace');
      console.log('Redis keyspace info before flush:', info);

      // Flush ALL databases (use with caution!)
      await redis.flushall();

      // Verify flush
      const infoAfter = await redis.info('keyspace');
      console.log('Redis keyspace info after flush:', infoAfter);

      return {
        message: 'ALL Redis databases flushed successfully',
        warning: 'This cleared ALL Redis databases, not just the current one',
        infoBefore: info,
        infoAfter: infoAfter,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to flush all Redis databases: ${error.message}`,
      );
    }
  }

  @Get('debug/redis-info')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async getRedisInfo() {
    try {
      const redis = OrderBookManager.getRedisClient();

      // Get comprehensive Redis info
      const [dbSize, info, memory, keyspace, allKeys] = await Promise.all([
        redis.dbsize(),
        redis.info(),
        redis.info('memory'),
        redis.info('keyspace'),
        redis.keys('*'),
      ]);

      // Parse keys by pattern
      const keysByPattern = {
        orderbook: allKeys.filter((key) => key.includes('orderbook')),
        orders: allKeys.filter((key) => key.includes('orders')),
        other: allKeys.filter(
          (key) => !key.includes('orderbook') && !key.includes('orders'),
        ),
      };

      return {
        dbSize,
        totalKeys: allKeys.length,
        keysByPattern,
        allKeys,
        info: {
          server: info
            .split('\n')
            .filter((line) => line.startsWith('redis_version')),
          memory: memory
            .split('\n')
            .filter(
              (line) =>
                line.startsWith('used_memory_human') ||
                line.startsWith('used_memory_peak_human'),
            ),
          keyspace: keyspace,
        },
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get Redis info: ${error.message}`,
      );
    }
  }

  @Post('debug/clean-mongodb')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async cleanMongoDB(@Query('symbol') symbol?: string) {
    try {
      console.log('🧹 CLEANING MONGODB...');

      let orderFilter = {};
      let tradeFilter = {};

      if (symbol) {
        orderFilter = { symbol };
        tradeFilter = { symbol };
        console.log(`Cleaning data for symbol: ${symbol}`);
      } else {
        console.log('Cleaning ALL data from MongoDB');
      }

      // Get counts before deletion
      const [ordersBefore, tradesBefore] = await Promise.all([
        this.orderModel.countDocuments(orderFilter),
        this.tradeModel.countDocuments(tradeFilter),
      ]);

      console.log(
        `Before cleanup: ${ordersBefore} orders, ${tradesBefore} trades`,
      );

      // Delete all matching documents
      const [orderResult, tradeResult] = await Promise.all([
        this.orderModel.deleteMany(orderFilter),
        this.tradeModel.deleteMany(tradeFilter),
      ]);

      console.log(
        `Deleted: ${orderResult.deletedCount} orders, ${tradeResult.deletedCount} trades`,
      );

      return {
        message: 'MongoDB cleaned successfully',
        symbol: symbol || 'ALL',
        deleted: {
          orders: orderResult.deletedCount,
          trades: tradeResult.deletedCount,
        },
        before: {
          orders: ordersBefore,
          trades: tradesBefore,
        },
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to clean MongoDB: ${error.message}`,
      );
    }
  }

  @Post('debug/nuke-everything')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async nukeEverything() {
    try {
      console.log('💥 NUCLEAR OPTION: CLEANING EVERYTHING...');

      // Step 1: Stop matching
      (this.matchingService as any).matchingEnabled = false;
      console.log('✅ Matching engine stopped');

      // Step 2: Get counts before
      const [ordersBefore, tradesBefore, redisKeysBefore] = await Promise.all([
        this.orderModel.countDocuments({}),
        this.tradeModel.countDocuments({}),
        OrderBookManager.getRedisClient().dbsize(),
      ]);

      console.log(
        `Before nuke: ${ordersBefore} orders, ${tradesBefore} trades, ${redisKeysBefore} Redis keys`,
      );

      // Step 3: Delete everything from MongoDB
      const [orderResult, tradeResult] = await Promise.all([
        this.orderModel.deleteMany({}),
        this.tradeModel.deleteMany({}),
      ]);

      // Step 4: Flush Redis
      await OrderBookManager.getRedisClient().flushdb();

      // Step 5: Re-enable matching
      (this.matchingService as any).matchingEnabled = true;
      console.log('✅ Matching engine re-enabled');

      // Step 6: Verify cleanup
      const [ordersAfter, tradesAfter, redisKeysAfter] = await Promise.all([
        this.orderModel.countDocuments({}),
        this.tradeModel.countDocuments({}),
        OrderBookManager.getRedisClient().dbsize(),
      ]);

      return {
        message: '💥 NUCLEAR CLEANUP COMPLETED',
        warning: 'ALL orders and trades have been deleted from the system',
        deleted: {
          orders: orderResult.deletedCount,
          trades: tradeResult.deletedCount,
          redisKeys: redisKeysBefore,
        },
        after: {
          orders: ordersAfter,
          trades: tradesAfter,
          redisKeys: redisKeysAfter,
        },
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to nuke everything: ${error.message}`,
      );
    }
  }

  @Get('market-stats/:productId')
  async getMarketStatistics(@Param('productId') productId: string) {
    try {
      // Validate productId format
      if (!Types.ObjectId.isValid(productId)) {
        throw new BadRequestException('Invalid product ID format');
      }

      // Get the symbol for this product
      const symbol =
        await this.productMarketService.generateProductSymbol(productId);

      // Get the last 24 hours and 52 weeks timestamps
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const oneYearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);

      // Get all trades for this symbol
      const allTrades = await this.tradeModel
        .find({ symbol })
        .sort({ createdAt: -1 })
        .exec();

      // Get trades from last 24 hours
      const tradesLast24h = allTrades.filter(
        (trade) => (trade as any).createdAt >= oneDayAgo,
      );

      // Get trades from last 52 weeks
      const tradesLast52w = allTrades.filter(
        (trade) => (trade as any).createdAt >= oneYearAgo,
      );

      // Calculate statistics
      const lastTrade = allTrades[0];
      const lastPrice = lastTrade ? lastTrade.price : 0;

      // 24h statistics
      const trades24h = tradesLast24h;
      const volume24h = trades24h.reduce(
        (sum, trade) => sum + trade.quantity,
        0,
      );
      const prices24h = trades24h.map((trade) => trade.price);
      const high24h = prices24h.length > 0 ? Math.max(...prices24h) : 0;
      const low24h = prices24h.length > 0 ? Math.min(...prices24h) : 0;

      // Find open price (first trade 24h ago, or use last price if no trades)
      const openPrice =
        trades24h.length > 0
          ? trades24h[trades24h.length - 1].price
          : lastPrice;
      const change24h = lastPrice - openPrice;
      const changePercent24h =
        openPrice > 0 ? (change24h / openPrice) * 100 : 0;

      // 52 week statistics
      const prices52w = tradesLast52w.map((trade) => trade.price);
      const high52w = prices52w.length > 0 ? Math.max(...prices52w) : 0;
      const low52w = prices52w.length > 0 ? Math.min(...prices52w) : 0;

      return {
        productId,
        symbol,
        lastPrice: Number(lastPrice.toFixed(2)),
        change24h: Number(change24h.toFixed(2)),
        changePercent24h: Number(changePercent24h.toFixed(2)),
        high24h: Number(high24h.toFixed(2)),
        low24h: Number(low24h.toFixed(2)),
        volume24h,
        openPrice: Number(openPrice.toFixed(2)),
        high52w: Number(high52w.toFixed(2)),
        low52w: Number(low52w.toFixed(2)),
        lastUpdate: lastTrade ? (lastTrade as any).createdAt : null,
        totalTrades: allTrades.length,
        trades24h: trades24h.length,
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get market statistics: ${error.message}`,
      );
    }
  }

  @Get('last-trade-price/:skuId')
  async getLastTradePrice(@Param('skuId') skuId: string) {
    try {
      // Find the listing by SKU ID
      const listing = await this.listingModel.findOne({ skuId: skuId });
      if (!listing) {
        console.log('❌ Listing not found for SKU:', skuId);
        throw new BadRequestException(`Listing not found for SKU: ${skuId}`);
      }

      // Find the last two trades for this product listing
      const lastTwoTrades = await this.tradeModel.find(
        { productId: listing.productId },
        { price: 1, quantity: 1, createdAt: 1 },
        { sort: { createdAt: -1 }, limit: 2 },
      );

      if (lastTwoTrades.length === 0) {
        return {
          skuId,
          lastTradePrice: null,
          lastTradeQuantity: null,
          lastTradeTime: null,
          priceTrend: null,
          trendValue: null,
          trendPercentage: null,
          message: 'No trades found for this product',
        };
      }

      const lastTrade = lastTwoTrades[0];
      const secondLastTrade = lastTwoTrades[1];

      // Calculate price trend
      let priceTrend = null;
      let trendValue = null;
      let trendPercentage = null;

      if (secondLastTrade) {
        trendValue = Number(
          (lastTrade.price - secondLastTrade.price).toFixed(2),
        );
        trendPercentage = Number(
          ((trendValue / secondLastTrade.price) * 100).toFixed(2),
        );
        priceTrend = trendValue > 0 ? 'up' : trendValue < 0 ? 'down' : 'stable';
      }

      // console.log('✅ Found last trade:', lastTrade);
      // console.log(
      //   'Previous trade price:',
      //   secondLastTrade ? secondLastTrade.price : 'N/A',
      // );
      // console.log('Price trend:', priceTrend, 'Value:', trendValue);

      // Get createdAt timestamp
      const lastTradeTime = (lastTrade as any).createdAt;

      return {
        skuId,
        lastTradePrice: lastTrade.price,
        lastTradeQuantity: lastTrade.quantity,
        lastTradeTime,
        priceTrend,
        trendValue,
        // trendPercentage,
        previousPrice: secondLastTrade ? secondLastTrade.price : null,
        message: 'Last trade found successfully',
      };
    } catch (error) {
      console.error('❌ Error fetching last trade price:', error);
      throw new BadRequestException(
        `Failed to get last trade price: ${error.message}`,
      );
    }
  }

  @Get('market-price/:productId')
  async getMarketPrice(
    @Param('productId') productId: string,
    @Query('side') side: string,
    @Query('quantity') quantity: string,
  ) {
    try {
      // Validate inputs
      if (!side || (side !== 'BUY' && side !== 'SELL')) {
        throw new BadRequestException('side must be either BUY or SELL');
      }

      const quantityNum = parseFloat(quantity);
      if (!quantity || isNaN(quantityNum) || quantityNum <= 0) {
        throw new BadRequestException('quantity must be a positive number');
      }

      // Get listing to find symbol (skuId)
      // Accept listingId (preferred), productId, or skuId for backwards compatibility.
      let listing = Types.ObjectId.isValid(productId)
        ? await this.listingModel.findById(productId)
        : null;

      if (!listing) {
        if (Types.ObjectId.isValid(productId)) {
          listing = await this.listingModel
            .findOne({
              productId: new Types.ObjectId(productId),
              status: 'active',
            })
            .sort({ createdAt: -1 })
            .exec();
        }

        if (!listing) {
          listing = await this.listingModel
            .findOne({ skuId: productId, status: 'active' })
            .sort({ createdAt: -1 })
            .exec();
        }
      }

      if (!listing) {
        throw new BadRequestException(
          'Listing not found. Provide a valid listingId, productId, or skuId.',
        );
      }

      const symbol = listing.skuId;

      // Get orderbook orders for the opposite side
      // For BUY orders, we need SELL orders (asks)
      // For SELL orders, we need BUY orders (bids)
      const oppositeSide = side === 'BUY' ? 'SELL' : 'BUY';
      const orders = await OrderBookManager.getAllOrders(symbol, oppositeSide);

      console.log('Market price calculation debug:');
      console.log('Symbol:', symbol);
      console.log('Requested side:', side);
      console.log('Looking for orders on opposite side:', oppositeSide);
      console.log('Orders found:', orders.length);
      console.log(
        'First 5 orders:',
        orders.slice(0, 5).map((o) => ({
          price: o.price,
          quantity: o.quantity,
          filledQuantity: o.filledQuantity || 0,
          available: o.quantity - (o.filledQuantity || 0),
        })),
      );

      if (!orders || orders.length === 0) {
        return {
          canFill: false,
          displayPrice: null,
          priceSource: null,
          estimatedPrice: null,
          estimatedTotal: null,
          availableQuantity: 0,
          message: `No ${oppositeSide.toLowerCase()} orders available in orderbook`,
        };
      }

      const getBestBookPrice = () => {
        for (const order of orders) {
          const availableInOrder =
            Number(order.quantity || 0) - Number(order.filledQuantity || 0);
          if (availableInOrder > 0) {
            return Number(order.price);
          }
        }
        return null;
      };

      const displayPrice = getBestBookPrice();
      const priceSource = displayPrice !== null ? 'BOOK' : null;

      // Calculate estimated execution price by walking through orders
      let remainingQuantity = quantityNum;
      let totalCost = 0;
      let filledQuantity = 0;

      for (const order of orders) {
        if (remainingQuantity <= 0) break;

        const availableInOrder = order.quantity - (order.filledQuantity || 0);
        if (availableInOrder <= 0) continue;

        const quantityFromThisOrder = Math.min(
          remainingQuantity,
          availableInOrder,
        );
        totalCost += quantityFromThisOrder * order.price;
        filledQuantity += quantityFromThisOrder;
        remainingQuantity -= quantityFromThisOrder;
      }

      const canFill = remainingQuantity === 0;
      const estimatedPrice =
        filledQuantity > 0 ? totalCost / filledQuantity : null;
      const estimatedTotal = filledQuantity > 0 ? totalCost : null;

      // Additional warning if canFill is false - listing API can be used as fallback
      const fallbackMessage = !canFill
        ? ' (Check product listings API for additional supply from sellers)'
        : '';

      return {
        canFill,
        displayPrice,
        priceSource,
        estimatedPrice: estimatedPrice
          ? parseFloat(estimatedPrice.toFixed(2))
          : null,
        estimatedTotal: estimatedTotal
          ? parseFloat(estimatedTotal.toFixed(2))
          : null,
        requestedQuantity: quantityNum,
        availableQuantity: filledQuantity,
        message: canFill
          ? 'Order can be fully filled from orderbook'
          : `Only ${filledQuantity} kg available in orderbook out of ${quantityNum} requested${fallbackMessage}`,
      };
    } catch (error) {
      console.error('Error calculating market price:', error);
      throw new BadRequestException(
        `Failed to calculate market price: ${error.message}`,
      );
    }
  }

  @Get('price-update/:skuId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  async priceUpdate(@Param('skuId') skuId: string) {
    this.priceGateway.broadcastPriceUpdate(skuId, {
      skuId,
      lastTradePrice: 90,
      lastTradeQuantity: 8,
      lastTradeTime: null,
      priceTrend: 'up',
      trendValue: 10,
      trendPercentage: 10.0,
      message: 'Wow!',
    });
    return {
      skuId,
      lastTradePrice: 14.0,
      lastTradeQuantity: 8,
      lastTradeTime: null,
      priceTrend: 'up',
      trendValue: 4,
      trendPercentage: 4.0,
      message: 'Wow!',
    };
  }

  @Get('seller/today-summary')
  @UseGuards(JwtAuthGuard)
  async getSellerTodaySummary(@Request() req) {
    try {
      // Extract user ID from JWT token
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }
      if (!Types.ObjectId.isValid(userId.toString())) {
        throw new BadRequestException('Invalid seller ID format');
      }

      const sellerId = userId.toString();
      const sellerObjectId = new Types.ObjectId(sellerId);

      // Get today's start and end timestamps
      const today = new Date();
      const todayStart = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate(),
        0,
        0,
        0,
        0,
      );
      const todayEnd = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate(),
        23,
        59,
        59,
        999,
      );

      // Get all SELL orders created today for this seller
      const todaysSellOrders = await this.orderModel.find({
        userId: sellerObjectId,
        side: 'SELL',
        entryType: { $ne: 'FILLED_SNAPSHOT' },
        createdAt: { $gte: todayStart, $lte: todayEnd },
      });

      if (todaysSellOrders.length === 0) {
        return {
          sellerId,
          date: todayStart.toISOString().split('T')[0],
          totalListedToday: 0,
          totalListedQuantityToday: 0,
          totalSoldToday: 0,
          totalSoldQuantityToday: 0,
          totalValueListed: 0,
          totalValueSold: 0,
          message: 'No listings created today',
        };
      }

      const todaysSellOrderIds = todaysSellOrders.map((o) => o._id);

      // Get all trades from today where the seller matches
      const todaysTrades = await this.tradeModel.find({
        sellOrderId: { $in: todaysSellOrderIds },
        createdAt: { $gte: todayStart, $lte: todayEnd },
      });

      // Calculate totals
      let totalListedQuantity = 0;
      let totalSoldQuantity = 0;
      let totalValueListed = 0;
      let totalValueSold = 0;

      // Sum listed quantities and values
      todaysSellOrders.forEach((order) => {
        totalListedQuantity += order.quantity;
        totalValueListed += order.price * order.quantity;
      });

      // Sum sold quantities and values
      todaysTrades.forEach((trade) => {
        totalSoldQuantity += trade.quantity;
        totalValueSold += trade.price * trade.quantity;
      });

      return {
        sellerId,
        date: todayStart.toISOString().split('T')[0],
        totalListedToday: todaysSellOrders.length,
        totalListedQuantityToday: totalListedQuantity,
        totalSoldToday: todaysTrades.length,
        totalSoldQuantityToday: totalSoldQuantity,
        totalValueListed: Number(totalValueListed.toFixed(2)),
        totalValueSold: Number(totalValueSold.toFixed(2)),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get seller today summary: ${error.message}`,
      );
    }
  }

  @Get('seller/inventory-summary')
  @UseGuards(JwtAuthGuard)
  async getSellerInventorySummary(@Request() req) {
    try {
      // Extract user ID from JWT token
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }
      if (!Types.ObjectId.isValid(userId.toString())) {
        throw new BadRequestException('Invalid seller ID format');
      }

      const sellerId = userId.toString();
      const sellerObjectId = new Types.ObjectId(sellerId);

      // Get all SELL orders for this seller
      const sellOrders = await this.orderModel.find({
        userId: sellerObjectId,
        side: 'SELL',
        entryType: { $ne: 'FILLED_SNAPSHOT' },
      });

      if (sellOrders.length === 0) {
        return {
          sellerId,
          totalListings: 0,
          totalListedQuantity: 0,
          totalSoldQuantity: 0,
          totalUnsolodQuantity: 0,
          averageUnitPrice: 0,
          totalValue: 0,
          soldValue: 0,
          message: 'No listings found for this seller',
        };
      }

      const sellOrderIds = sellOrders.map((o) => o._id);

      // Get all trades where the seller is the seller (sellOrderId matches our sell orders)
      const trades = await this.tradeModel
        .find({
          sellOrderId: { $in: sellOrderIds },
        })
        .exec();

      // Calculate totals
      let totalListedQuantity = 0;
      let totalSoldQuantity = 0;
      let totalValue = 0;
      let soldValue = 0;

      // Sum up listed quantities from sell orders
      sellOrders.forEach((order) => {
        totalListedQuantity += order.quantity;
        totalValue += order.price * order.quantity;
      });

      // Sum up sold quantities and values from trades
      trades.forEach((trade) => {
        totalSoldQuantity += trade.quantity;
        soldValue += trade.price * trade.quantity;
      });

      const totalUnsolodQuantity = totalListedQuantity - totalSoldQuantity;
      const averageUnitPrice =
        totalListedQuantity > 0 ? totalValue / totalListedQuantity : 0;

      return {
        sellerId,
        totalListings: sellOrders.length,
        totalListedQuantity,
        totalSoldQuantity,
        totalUnsolodQuantity,
        averageUnitPrice: Number(averageUnitPrice.toFixed(2)),
        totalValue: Number(totalValue.toFixed(2)),
        soldValue: Number(soldValue.toFixed(2)),
        unsolodValue: Number((totalValue - soldValue).toFixed(2)),
        soldPercentage: Number(
          ((totalSoldQuantity / totalListedQuantity) * 100).toFixed(2),
        ),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get seller inventory summary: ${error.message}`,
      );
    }
  }

  @Get('seller/sales-chart')
  @UseGuards(JwtAuthGuard)
  async getSellerSalesChart(
    @Request() req,
    @Query('range') range: string = '1m',
  ) {
    try {
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }
      if (!Types.ObjectId.isValid(userId.toString())) {
        throw new BadRequestException('Invalid seller ID format');
      }

      const sellerId = userId.toString();
      const sellerObjectId = new Types.ObjectId(sellerId);

      // Validate range parameter
      const validRanges = ['1w', '1m', '3m', '1y'];
      if (!validRanges.includes(range)) {
        throw new BadRequestException(
          `Invalid range. Must be one of: ${validRanges.join(', ')}`,
        );
      }

      // Get all SELL orders for this seller
      const sellOrders = await this.orderModel.find({
        userId: sellerObjectId,
        side: 'SELL',
        entryType: { $ne: 'FILLED_SNAPSHOT' },
      });

      const now = new Date();
      const buckets: Array<{
        label: string;
        start: Date;
        end: Date;
        totalQuantity: number;
        totalValue: number;
        orders: number;
      }> = [];

      // Pre-create buckets based on range
      if (range === '1w') {
        // 7 days (current week, Sunday to Saturday)
        const day = now.getDay(); // 0 = Sunday
        const weekStart = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() - day,
        );

        for (let i = 0; i < 7; i++) {
          const bucketStart = new Date(
            weekStart.getFullYear(),
            weekStart.getMonth(),
            weekStart.getDate() + i,
          );
          const bucketEnd = new Date(bucketStart);
          bucketEnd.setHours(23, 59, 59, 999);

          const dayNames = [
            'Sunday',
            'Monday',
            'Tuesday',
            'Wednesday',
            'Thursday',
            'Friday',
            'Saturday',
          ];
          buckets.push({
            label: dayNames[i],
            start: bucketStart,
            end: bucketEnd,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          });
        }
      } else if (range === '1m') {
        // 4 weeks in current month
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

        for (let i = 0; i < 4; i++) {
          const bucketStart = new Date(
            monthStart.getFullYear(),
            monthStart.getMonth(),
            monthStart.getDate() + i * 7,
          );
          const bucketEnd = new Date(
            bucketStart.getFullYear(),
            bucketStart.getMonth(),
            bucketStart.getDate() + 6,
            23,
            59,
            59,
            999,
          );

          buckets.push({
            label: `Week ${i + 1}`,
            start: bucketStart,
            end: bucketEnd,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          });
        }
      } else if (range === '3m') {
        // Last 3 months
        for (let i = 2; i >= 0; i--) {
          const bucketStart = new Date(
            now.getFullYear(),
            now.getMonth() - i,
            1,
          );
          const bucketEnd = new Date(
            bucketStart.getFullYear(),
            bucketStart.getMonth() + 1,
            0,
            23,
            59,
            59,
            999,
          );

          const monthNames = [
            'Jan',
            'Feb',
            'Mar',
            'Apr',
            'May',
            'Jun',
            'Jul',
            'Aug',
            'Sep',
            'Oct',
            'Nov',
            'Dec',
          ];
          buckets.push({
            label: monthNames[bucketStart.getMonth()],
            start: bucketStart,
            end: bucketEnd,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          });
        }
      } else if (range === '1y') {
        // 12 months of current year
        for (let i = 0; i < 12; i++) {
          const bucketStart = new Date(now.getFullYear(), i, 1);
          const bucketEnd = new Date(
            bucketStart.getFullYear(),
            bucketStart.getMonth() + 1,
            0,
            23,
            59,
            59,
            999,
          );

          const monthNames = [
            'Jan',
            'Feb',
            'Mar',
            'Apr',
            'May',
            'Jun',
            'Jul',
            'Aug',
            'Sep',
            'Oct',
            'Nov',
            'Dec',
          ];
          buckets.push({
            label: monthNames[i],
            start: bucketStart,
            end: bucketEnd,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          });
        }
      }

      if (sellOrders.length === 0) {
        return {
          sellerId,
          range,
          buckets: buckets.map((b) => ({
            label: b.label,
            start: b.start,
            end: b.end,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          })),
          totals: {
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          },
          message: 'No sell orders found for this seller',
        };
      }

      const sellOrderIds = sellOrders.map((o) => o._id);

      // Get earliest bucket start for trade filtering
      const earliestStart = buckets[0].start;

      const tradeFilter: any = {
        sellOrderId: { $in: sellOrderIds },
        createdAt: { $gte: earliestStart },
      };

      const trades = await this.tradeModel.find(tradeFilter).exec();

      // Fill buckets with trade data
      const bucketOrderCounts = new Map<number, Set<string>>();
      buckets.forEach((_, idx) => bucketOrderCounts.set(idx, new Set()));

      trades.forEach((trade) => {
        const tradeDate = new Date((trade as any).createdAt);
        const qty = Number(trade.quantity) || 0;
        const value = Number(trade.price) * qty;

        // Find matching bucket
        const bucketIdx = buckets.findIndex(
          (b) => tradeDate >= b.start && tradeDate <= b.end,
        );

        if (bucketIdx !== -1) {
          const bucket = buckets[bucketIdx];
          bucket.totalQuantity += qty;
          bucket.totalValue += value;
          bucketOrderCounts.get(bucketIdx).add(trade.sellOrderId.toString());
        }
      });

      buckets.forEach((bucket, idx) => {
        bucket.orders = bucketOrderCounts.get(idx).size;
      });

      // Calculate overall totals
      const allOrderIds = new Set<string>();
      trades.forEach((trade) => allOrderIds.add(trade.sellOrderId.toString()));
      const totals = buckets.reduce(
        (acc, b) => {
          acc.totalQuantity += b.totalQuantity;
          acc.totalValue += b.totalValue;
          acc.orders = allOrderIds.size;
          return acc;
        },
        { totalQuantity: 0, totalValue: 0, orders: 0 },
      );

      return {
        sellerId,
        range,
        buckets: buckets.map((b) => ({
          label: b.label,
          start: b.start,
          end: b.end,
          totalQuantity: b.totalQuantity,
          totalValue: Number(b.totalValue.toFixed(2)),
          orders: b.orders,
        })),
        totals: {
          totalQuantity: totals.totalQuantity,
          totalValue: Number(totals.totalValue.toFixed(2)),
          orders: totals.orders,
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get seller sales chart: ${error.message}`,
      );
    }
  }

  @Get('buyer/inventory-summary')
  @UseGuards(JwtAuthGuard)
  async getBuyerInventorySummary(@Request() req) {
    try {
      // Extract user ID from JWT token
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }
      if (!Types.ObjectId.isValid(userId.toString())) {
        throw new BadRequestException('Invalid buyer ID format');
      }

      const buyerId = userId.toString();
      const buyerObjectId = new Types.ObjectId(buyerId);

      // Get all BUY orders for this buyer
      const buyOrders = await this.orderModel.find({
        userId: buyerObjectId,
        side: 'BUY',
        entryType: { $ne: 'FILLED_SNAPSHOT' },
      });

      if (buyOrders.length === 0) {
        return {
          buyerId,
          totalOrders: 0,
          totalOrderedQuantity: 0,
          totalPurchasedQuantity: 0,
          totalPendingQuantity: 0,
          averageUnitPrice: 0,
          totalOrderValue: 0,
          totalSpent: 0,
          pendingValue: 0,
          purchasedPercentage: 0,
          orders: 0,
          message: 'No buy orders found for this buyer',
        };
      }

      const buyOrderIds = buyOrders.map((o) => o._id);

      // Get all trades where the buyer is the buyer (buyOrderId matches our buy orders)
      const trades = await this.tradeModel
        .find({
          buyOrderId: { $in: buyOrderIds },
        })
        .exec();

      // Calculate totals
      let totalOrderedQuantity = 0;
      let totalPurchasedQuantity = 0;
      let totalOrderValue = 0;
      let totalSpent = 0;

      // Sum up ordered quantities from buy orders
      buyOrders.forEach((order) => {
        totalOrderedQuantity += order.quantity;
        totalOrderValue += order.price * order.quantity;
      });

      // Sum up purchased quantities and values from trades
      trades.forEach((trade) => {
        totalPurchasedQuantity += trade.quantity;
        totalSpent += trade.price * trade.quantity;
      });

      const totalPendingQuantity =
        totalOrderedQuantity - totalPurchasedQuantity;
      const averageUnitPrice =
        totalOrderedQuantity > 0 ? totalOrderValue / totalOrderedQuantity : 0;
      const pendingValue = totalOrderValue - totalSpent;

      const filledOrders =
        trades.length > 0
          ? new Set(trades.map((t) => t.buyOrderId.toString())).size
          : 0;
      return {
        buyerId,
        totalOrders: buyOrders.length,
        totalOrderedQuantity,
        totalPurchasedQuantity,
        totalPendingQuantity,
        averageUnitPrice: Number(averageUnitPrice.toFixed(2)),
        totalOrderValue: Number(totalOrderValue.toFixed(2)),
        totalSpent: Number(totalSpent.toFixed(2)),
        pendingValue: Number(pendingValue.toFixed(2)),
        purchasedPercentage: Number(
          ((totalPurchasedQuantity / totalOrderedQuantity) * 100).toFixed(2),
        ),
        orders: filledOrders,
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get buyer inventory summary: ${error.message}`,
      );
    }
  }

  @Get('buyer/today-summary')
  @UseGuards(JwtAuthGuard)
  async getBuyerTodaySummary(@Request() req) {
    try {
      // Extract user ID from JWT token
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }
      if (!Types.ObjectId.isValid(userId.toString())) {
        throw new BadRequestException('Invalid buyer ID format');
      }

      const buyerId = userId.toString();
      const buyerObjectId = new Types.ObjectId(buyerId);

      // Get today's start and end timestamps
      const today = new Date();
      const todayStart = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate(),
        0,
        0,
        0,
        0,
      );
      const todayEnd = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate(),
        23,
        59,
        59,
        999,
      );

      // Get all BUY orders created today for this buyer
      const todaysBuyOrders = await this.orderModel.find({
        userId: buyerObjectId,
        side: 'BUY',
        entryType: { $ne: 'FILLED_SNAPSHOT' },
        createdAt: { $gte: todayStart, $lte: todayEnd },
      });

      // Count by status
      const filledCount = todaysBuyOrders.filter(
        (o) => o.status === 'FILLED',
      ).length;
      const partiallyFilledCount = todaysBuyOrders.filter(
        (o) => o.status === 'PARTIALLY_FILLED',
      ).length;
      const pendingCount = todaysBuyOrders.filter(
        (o) => o.status === 'OPEN',
      ).length;

      // Calculate quantities by status
      let filledQuantity = 0;
      let partiallyFilledQuantity = 0;
      let pendingQuantity = 0;
      let filledValue = 0;
      let partiallyFilledValue = 0;
      let pendingValue = 0;

      todaysBuyOrders.forEach((order) => {
        const qty = order.quantity;
        const value = order.price * qty;

        if (order.status === 'FILLED') {
          filledQuantity += qty;
          filledValue += value;
        } else if (order.status === 'PARTIALLY_FILLED') {
          partiallyFilledQuantity += qty;
          partiallyFilledValue += value;
        } else if (order.status === 'OPEN') {
          pendingQuantity += qty;
          pendingValue += value;
        }
      });

      return {
        buyerId,
        date: todayStart.toISOString().split('T')[0],
        filled: {
          count: filledCount,
          quantity: filledQuantity,
          value: Number(filledValue.toFixed(2)),
          orders: filledCount,
        },
        partiallyFilled: {
          count: partiallyFilledCount,
          quantity: partiallyFilledQuantity,
          value: Number(partiallyFilledValue.toFixed(2)),
          orders: partiallyFilledCount,
        },
        pending: {
          count: pendingCount,
          quantity: pendingQuantity,
          value: Number(pendingValue.toFixed(2)),
          orders: pendingCount,
        },
        totals: {
          totalOrders: todaysBuyOrders.length,
          totalQuantity:
            filledQuantity + partiallyFilledQuantity + pendingQuantity,
          totalValue: Number(
            (filledValue + partiallyFilledValue + pendingValue).toFixed(2),
          ),
          orders: todaysBuyOrders.length,
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get buyer today summary: ${error.message}`,
      );
    }
  }

  @Get('buyer/purchases-chart')
  @UseGuards(JwtAuthGuard)
  async getBuyerPurchasesChart(
    @Request() req,
    @Query('range') range: string = '1m',
  ) {
    try {
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }
      if (!Types.ObjectId.isValid(userId.toString())) {
        throw new BadRequestException('Invalid buyer ID format');
      }

      const buyerId = userId.toString();
      const buyerObjectId = new Types.ObjectId(buyerId);

      // Validate range parameter
      const validRanges = ['1w', '1m', '3m', '1y'];
      if (!validRanges.includes(range)) {
        throw new BadRequestException(
          `Invalid range. Must be one of: ${validRanges.join(', ')}`,
        );
      }

      // Fetch BUY orders for this buyer
      const buyOrders = await this.orderModel.find({
        userId: buyerObjectId,
        side: 'BUY',
        status: { $in: ['FILLED', 'PARTIALLY_FILLED'] },
        entryType: { $ne: 'FILLED_SNAPSHOT' },
      });

      const now = new Date();
      const buckets: Array<{
        label: string;
        start: Date;
        end: Date;
        totalQuantity: number;
        totalValue: number;
        orders: number;
      }> = [];

      // Pre-create buckets based on range
      if (range === '1w') {
        const day = now.getDay();
        const weekStart = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() - day,
        );
        const dayNames = [
          'Sunday',
          'Monday',
          'Tuesday',
          'Wednesday',
          'Thursday',
          'Friday',
          'Saturday',
        ];
        for (let i = 0; i < 7; i++) {
          const bucketStart = new Date(
            weekStart.getFullYear(),
            weekStart.getMonth(),
            weekStart.getDate() + i,
          );
          const bucketEnd = new Date(bucketStart);
          bucketEnd.setHours(23, 59, 59, 999);
          buckets.push({
            label: dayNames[i],
            start: bucketStart,
            end: bucketEnd,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          });
        }
      } else if (range === '1m') {
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        for (let i = 0; i < 4; i++) {
          const bucketStart = new Date(
            monthStart.getFullYear(),
            monthStart.getMonth(),
            monthStart.getDate() + i * 7,
          );
          const bucketEnd = new Date(
            bucketStart.getFullYear(),
            bucketStart.getMonth(),
            bucketStart.getDate() + 6,
            23,
            59,
            59,
            999,
          );
          buckets.push({
            label: `Week ${i + 1}`,
            start: bucketStart,
            end: bucketEnd,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          });
        }
      } else if (range === '3m') {
        for (let i = 2; i >= 0; i--) {
          const bucketStart = new Date(
            now.getFullYear(),
            now.getMonth() - i,
            1,
          );
          const bucketEnd = new Date(
            bucketStart.getFullYear(),
            bucketStart.getMonth() + 1,
            0,
            23,
            59,
            59,
            999,
          );

          const monthNames = [
            'Jan',
            'Feb',
            'Mar',
            'Apr',
            'May',
            'Jun',
            'Jul',
            'Aug',
            'Sep',
            'Oct',
            'Nov',
            'Dec',
          ];
          buckets.push({
            label: monthNames[bucketStart.getMonth()],
            start: bucketStart,
            end: bucketEnd,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          });
        }
      } else if (range === '1y') {
        for (let i = 0; i < 12; i++) {
          const bucketStart = new Date(now.getFullYear(), i, 1);
          const bucketEnd = new Date(
            bucketStart.getFullYear(),
            bucketStart.getMonth() + 1,
            0,
            23,
            59,
            59,
            999,
          );
          const monthNames = [
            'Jan',
            'Feb',
            'Mar',
            'Apr',
            'May',
            'Jun',
            'Jul',
            'Aug',
            'Sep',
            'Oct',
            'Nov',
            'Dec',
          ];
          buckets.push({
            label: monthNames[i],
            start: bucketStart,
            end: bucketEnd,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          });
        }
      }

      if (buyOrders.length === 0) {
        return {
          buyerId,
          range,
          buckets: buckets.map((b) => ({
            label: b.label,
            start: b.start,
            end: b.end,
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          })),
          totals: {
            totalQuantity: 0,
            totalValue: 0,
            orders: 0,
          },
          message: 'No buy orders found for this buyer',
        };
      }

      // Fill buckets from orders: totalQuantity = sum of order.filledQuantity per bucket (by order createdAt)
      const bucketOrderCounts = new Map<number, Set<string>>();
      buckets.forEach((_, idx) => bucketOrderCounts.set(idx, new Set()));

      buyOrders.forEach((order) => {
        const orderDate = new Date((order as any).createdAt);
        const filledQty = Number((order as any).filledQuantity) || 0;
        const orderValue = filledQty * (Number((order as any).price) || 0);
        const bucketIdx = buckets.findIndex(
          (b) => orderDate >= b.start && orderDate <= b.end,
        );
        if (bucketIdx !== -1) {
          const bucket = buckets[bucketIdx];
          bucket.totalQuantity += filledQty;
          bucket.totalValue += orderValue;
          bucketOrderCounts.get(bucketIdx).add(order._id.toString());
        }
      });

      buckets.forEach((bucket, idx) => {
        bucket.orders = bucketOrderCounts.get(idx).size;
      });

      const totals = buckets.reduce(
        (acc, b) => {
          acc.totalQuantity += b.totalQuantity;
          acc.totalValue += b.totalValue;
          acc.orders += b.orders;
          return acc;
        },
        { totalQuantity: 0, totalValue: 0, orders: 0 },
      );

      return {
        buyerId,
        range,
        buckets: buckets.map((b) => ({
          label: b.label,
          start: b.start,
          end: b.end,
          totalQuantity: b.totalQuantity,
          totalValue: Number(b.totalValue.toFixed(2)),
          orders: b.orders,
        })),
        totals: {
          totalQuantity: totals.totalQuantity,
          totalValue: Number(totals.totalValue.toFixed(2)),
          orders: totals.orders,
        },
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get buyer purchases chart: ${error.message}`,
      );
    }
  }
}

import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Delete,
  Query,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { MatchingService } from './matching.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { MarketService } from './market.service';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Order } from './order.schema';
import { Trade } from './trade.schema';

@Controller('orders')
export class OrderbookController {
  constructor(
    private readonly matchingService: MatchingService,
    private readonly marketService: MarketService,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
  ) {}

  @Post()
  async placeOrder(@Body() orderDto: CreateOrderDto) {
    return this.matchingService.placeOrder(orderDto);
  }

  @Get('markets')
  async getMarkets() {
    return this.marketService.getAllMarkets();
  }

  @Get('all')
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
      if (userId) filter.userId = userId;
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
          .populate('productId', 'name category')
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
          filledQuantity: order.status === 'FILLED' ? order.quantity : 0,
          remainingQuantity: order.status === 'OPEN' ? order.quantity : 0,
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

  @Get('trades')
  async getAllTrades() {
    return this.tradeModel.find().populate('buyOrderId sellOrderId').exec();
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
            // Filter out trades with invalid data
            const price = Number(trade.price);
            const quantity = Number(trade.quantity);
            return (
              !isNaN(price) && !isNaN(quantity) && price > 0 && quantity > 0
            );
          })
          .map((trade) => ({
            _id: trade._id,
            symbol,
            buyOrderId: trade.buyOrderId._id,
            sellOrderId: trade.sellOrderId._id,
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

  @Get('my')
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
      const filter: any = { userId };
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
          filledQuantity: order.status === 'FILLED' ? order.quantity : 0,
          remainingQuantity: order.status === 'OPEN' ? order.quantity : 0,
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
          status: 'OPEN',
        })
        .sort({ price: -1, createdAt: 1 })
        .limit(maxDepth)
        .select('price quantity createdAt userId')
        .exec();

      // Get sell orders (sorted by lowest price first)
      const sellOrders = await this.orderModel
        .find({
          symbol,
          side: 'SELL',
          status: 'OPEN',
        })
        .sort({ price: 1, createdAt: 1 })
        .limit(maxDepth)
        .select('price quantity createdAt userId')
        .exec();

      // Group orders by price level and calculate cumulative quantities
      const groupOrdersByPrice = (
        orders: any[],
        isDescending: boolean = false,
      ) => {
        const grouped = orders.reduce((acc, order) => {
          const price = order.price;
          if (!acc[price]) {
            acc[price] = { price, quantity: 0, count: 0 };
          }
          acc[price].quantity += order.quantity;
          acc[price].count += 1;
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

  @Delete(':id')
  async cancelOrder(@Param('id') orderId: string) {
    try {
      const order = await this.orderModel.findById(orderId);
      if (!order) {
        throw new NotFoundException(`Order with ID ${orderId} not found`);
      }

      if (order.status === 'FILLED') {
        throw new BadRequestException('Cannot cancel a filled order');
      }

      if (order.status === 'CANCELLED') {
        throw new BadRequestException('Order is already cancelled');
      }

      // Update order status to cancelled
      order.status = 'CANCELLED';
      await order.save();

      // Remove from Redis order book if it's still open
      if (order.status === 'OPEN' || order.status === 'PARTIALLY_FILLED') {
        await this.matchingService.removeOrderFromBook(order);
      }

      return {
        message: 'Order cancelled successfully',
        orderId: orderId,
        status: 'CANCELLED',
      };
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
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
}

import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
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
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@Controller('orders')
export class OrderbookController {
  constructor(
    private readonly matchingService: MatchingService,
    private readonly productMarketService: ProductMarketService,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  async placeOrder(@Body() orderDto: CreateOrderDto, @Request() req) {
    try {
      // Extract user ID from JWT token
      const userId =
        req.user?._id || req.user?.userId || req.user?.sub || req.user?.id;
      console.log('Authenticated user ID:', userId);
      console.log('Full user object:', req.user);

      if (!userId) {
        throw new BadRequestException(
          'User ID not found in authentication token',
        );
      }

      // Determine user model based on userType in JWT token
      const userModel = req.user?.userType === 'admin' ? 'Admin' : 'User';

      // Override userId from request body with authenticated user's ID
      const orderWithAuth = {
        ...orderDto,
        userId: userId.toString(),
        userModel: userModel,
      };

      console.log('Placing order:', orderWithAuth);
      const result = await this.matchingService.placeOrder(orderWithAuth);
      console.log('Order placed successfully:', result._id);
      return result;
    } catch (error) {
      console.error('Error placing order:', error.message);
      throw new BadRequestException(`Failed to place order: ${error.message}`);
    }
  }

  @Get('markets')
  async getMarkets() {
    return this.productMarketService.getAllTradableProducts();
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

  @Get('users/:userId/orders')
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
        .populate('productId', 'name category')
        .exec();

      return orders.map((order) => ({
        ...order.toObject(),
        filledQuantity: order.status === 'FILLED' ? order.quantity : 0,
        remainingQuantity: order.status === 'OPEN' ? order.quantity : 0,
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
    @Query('location') location?: string,
    @Query('includeAllLocations') includeAllLocations?: string,
  ) {
    try {
      const maxDepth = Math.min(Math.max(1, depth), 100);
      const showAllLocations = includeAllLocations === 'true';

      // Base query for orders
      const orderFilter: any = {
        symbol,
        status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
        ...(location && !showAllLocations && { location }),
      };

      // Get buy and sell orders with location information
      const [buyOrders, sellOrders] = await Promise.all([
        this.orderModel
          .find({ ...orderFilter, side: 'BUY' })
          .sort({ price: -1, createdAt: 1 })
          .limit(maxDepth * 5) // Get more to handle location grouping
          .select(
            'price quantity filledQuantity remainingQuantity location createdAt userId',
          )
          .exec(),
        this.orderModel
          .find({ ...orderFilter, side: 'SELL' })
          .sort({ price: 1, createdAt: 1 })
          .limit(maxDepth * 5)
          .select(
            'price quantity filledQuantity remainingQuantity location createdAt userId',
          )
          .exec(),
      ]);

      // Group orders by location and price
      const groupOrdersByLocationAndPrice = (
        orders: any[],
        isDescending: boolean = false,
      ) => {
        const locationGroups: any = {};

        orders.forEach((order) => {
          const orderLocation = order.location || 'Unknown';
          const price = order.price;
          const remainingQty =
            order.remainingQuantity ??
            order.quantity - (order.filledQuantity || 0);

          if (remainingQty > 0) {
            if (!locationGroups[orderLocation]) {
              locationGroups[orderLocation] = {};
            }

            if (!locationGroups[orderLocation][price]) {
              locationGroups[orderLocation][price] = {
                price,
                quantity: 0,
                count: 0,
                location: orderLocation,
              };
            }

            locationGroups[orderLocation][price].quantity += remainingQty;
            locationGroups[orderLocation][price].count += 1;
          }
        });

        // Convert to arrays and sort
        const result: any = {};
        Object.keys(locationGroups).forEach((loc) => {
          const priceOrders = Object.values(locationGroups[loc]) as any[];
          priceOrders.sort((a, b) =>
            isDescending ? b.price - a.price : a.price - b.price,
          );

          // Add cumulative quantities
          let cumulative = 0;
          result[loc] = priceOrders.slice(0, maxDepth).map((level) => {
            cumulative += level.quantity;
            return { ...level, cumulative };
          });
        });
        console.log('Grouped Orders:', result);
        return result;
      };

      const bidsByLocation = groupOrdersByLocationAndPrice(buyOrders, true);
      const asksByLocation = groupOrdersByLocationAndPrice(sellOrders, false);

      // Calculate global best prices
      let globalBestBid = null;
      let globalBestAsk = null;

      Object.values(bidsByLocation).forEach((bids: any[]) => {
        if (bids.length > 0) {
          const topBid = bids[0];
          if (!globalBestBid || topBid.price > globalBestBid.price) {
            globalBestBid = topBid;
          }
        }
      });

      Object.values(asksByLocation).forEach((asks: any[]) => {
        if (asks.length > 0) {
          const topAsk = asks[0];
          if (!globalBestAsk || topAsk.price < globalBestAsk.price) {
            globalBestAsk = topAsk;
          }
        }
      });

      // Calculate spreads and build location data
      const locations: any = {};
      const availableLocations = [
        ...new Set([
          ...Object.keys(bidsByLocation),
          ...Object.keys(asksByLocation),
        ]),
      ];

      availableLocations.forEach((loc) => {
        const bids = bidsByLocation[loc] || [];
        const asks = asksByLocation[loc] || [];

        const bestBid = bids.length > 0 ? bids[0].price : 0;
        const bestAsk = asks.length > 0 ? asks[0].price : 0;

        locations[loc] = {
          bids,
          asks,
          spread:
            bestAsk > 0 && bestBid > 0
              ? {
                  absolute: Number((bestAsk - bestBid).toFixed(2)),
                  percentage: Number(
                    (((bestAsk - bestBid) / bestAsk) * 100).toFixed(2),
                  ),
                }
              : undefined,
        };
      });

      // Create location summary
      const locationSummary: any = {};
      availableLocations.forEach((loc) => {
        const bids = bidsByLocation[loc] || [];
        const asks = asksByLocation[loc] || [];

        locationSummary[loc] = {
          totalBids: bids.length,
          totalAsks: asks.length,
          bidQuantity: bids.reduce((sum, bid) => sum + bid.quantity, 0),
          askQuantity: asks.reduce((sum, ask) => sum + ask.quantity, 0),
        };
      });

      // If requesting single location or legacy format, return simplified structure
      if (location && !showAllLocations) {
        const locationData = locations[location];
        if (locationData) {
          return {
            symbol,
            location,
            bids: locationData.bids,
            asks: locationData.asks,
            spread: locationData.spread,
            lastUpdate: new Date().toISOString(),
          };
        }
      }

      // Return location-enhanced orderbook
      return {
        symbol,
        locations,
        globalBest: {
          bestBid: globalBestBid,
          bestAsk: globalBestAsk,
          globalSpread:
            globalBestBid && globalBestAsk
              ? {
                  absolute: Number(
                    (globalBestAsk.price - globalBestBid.price).toFixed(2),
                  ),
                  percentage: Number(
                    (
                      ((globalBestAsk.price - globalBestBid.price) /
                        globalBestAsk.price) *
                      100
                    ).toFixed(2),
                  ),
                }
              : undefined,
        },
        availableLocations,
        locationSummary,
        lastUpdate: new Date().toISOString(),
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to get order book for ${symbol}: ${error.message}`,
      );
    }
  }

  @Put(':id')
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

  @Delete(':id')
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
  async cleanRedisOrderbook(@Param('symbol') symbol: string) {
    try {
      // Get all orders from MongoDB that are still OPEN
      const openOrders = await this.orderModel.find({
        symbol,
        status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
      });

      // Clear Redis orderbook completely
      // Get all orders and remove them one by one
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

  @Post('debug/resync-orders/:symbol')
  async resyncOrdersToRedis(@Param('symbol') symbol: string) {
    try {
      console.log(`🔄 RESYNCING ORDERS FROM MONGODB TO REDIS for ${symbol}...`);

      // Get all open orders for this symbol from MongoDB
      const openOrders = await this.orderModel
        .find({
          symbol: symbol,
          status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
          remainingQuantity: { $gt: 0 },
        })
        .exec();

      console.log(
        `Found ${openOrders.length} open orders in MongoDB for ${symbol}`,
      );

      let syncedCount = 0;
      let errors = [];

      // Add each order to Redis
      for (const order of openOrders) {
        try {
          await OrderBookManager.addOrder(order.toObject());
          syncedCount++;
          console.log(`✅ Synced order ${order._id} (${order.side}) to Redis`);
        } catch (error) {
          const errorMsg = `Failed to sync order ${order._id}: ${error.message}`;
          console.error(`❌ ${errorMsg}`);
          errors.push(errorMsg);
        }
      }

      // Verify Redis state after sync by checking orderbook
      let buyCount = 0;
      let sellCount = 0;
      try {
        const buyOrders = await OrderBookManager.getAllOrders(symbol, 'BUY');
        const sellOrders = await OrderBookManager.getAllOrders(symbol, 'SELL');
        buyCount = buyOrders.length;
        sellCount = sellOrders.length;
      } catch (error) {
        console.warn('Could not get Redis state verification:', error.message);
      }

      return {
        message: `Orders resynced for ${symbol}`,
        mongoOrders: openOrders.length,
        syncedToRedis: syncedCount,
        errors: errors,
        redisState: {
          buyOrders: buyCount,
          sellOrders: sellCount,
        },
        orders: openOrders.map((o) => ({
          id: o._id,
          side: o.side,
          price: o.price,
          quantity: o.remainingQuantity,
          location: o.location || 'no location',
        })),
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      console.error('❌ Error resyncing orders:', error);
      throw new BadRequestException(
        'Failed to resync orders: ' + error.message,
      );
    }
  }

  @Post('debug/flush-redis')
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
}

import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Order } from './order.schema';
import { Trade } from './trade.schema';
import { OrderBookManager } from './orderbook.manager';
import { CreateOrderDto } from './dto/create-order.dto';
import { ProductMarketService } from './product-market.service';
import { SellerInventoryService } from '../products/seller-inventory.service';
import { FundsService } from '../funds/funds.service';
import { OrderbookGateway } from './orderbook.gateway';
import { AtomicOrderService } from '../atomic-orders/atomic-order.service';
import { OrderStatusService } from '../order-status/order-status.service';
import { StorageUnitService } from '../storage/storage-unit.service';

@Injectable()
export class MatchingService {
  private matchingEnabled = true; // Circuit breaker
  private matchingInProgress = new Set<string>(); // Track symbols currently being matched

  constructor(
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
    private productMarketService: ProductMarketService,
    private sellerInventoryService: SellerInventoryService,
    private fundsService: FundsService,
    private atomicOrderService: AtomicOrderService,
    private orderStatusService: OrderStatusService,
    private storageUnitService: StorageUnitService,
    @Inject(forwardRef(() => OrderbookGateway))
    private orderbookGateway: OrderbookGateway,
  ) {}

  async placeOrder(orderDto: CreateOrderDto) {
    console.log('🛎️ New order received:', {
      type: orderDto.orderType,
      side: orderDto.side,
      price: orderDto.price,
      quantity: orderDto.quantity,
      productId: orderDto.productId,
      userId: orderDto.userId,
    });

    // CRITICAL: Verify Redis before allowing any order operations
    try {
      await this.verifyRedisConnection();
    } catch (error) {
      console.error('❌ CRITICAL: Cannot place order - Redis unavailable', {
        orderId: orderDto.userId,
        symbol: orderDto.symbol,
        error: error.message,
      });
      throw new Error(
        `Order placement blocked: Redis unavailable - ${error.message}`,
      );
    }

    // Validate market order
    if (orderDto.orderType === 'MARKET' && orderDto.price) {
      console.warn('❌ Invalid market order: price should not be specified');
      throw new Error('Market orders should not specify a price');
    }
    if (orderDto.orderType === 'LIMIT' && !orderDto.price) {
      console.warn('❌ Invalid limit order: price is required');
      throw new Error('Limit orders must specify a price');
    }

    // For sell orders, validate inventory availability
    if (orderDto.side === 'SELL') {
      if (orderDto.productListingId) {
        // If specific listing is provided, validate it
        await this.productMarketService.validateSellOrder(
          orderDto.productListingId,
          orderDto.quantity,
        );
      } else {
        // If no specific listing, check seller's overall inventory for the product
        await this.productMarketService.validateSellerInventory(
          orderDto.userId,
          orderDto.productId,
          orderDto.quantity,
        );
      }
    }
    // For buy orders, validate and reserve funds
    if (orderDto.side === 'BUY' && orderDto.price) {
      console.log('54 ke neeche', orderDto.price);
      const totalCost = orderDto.price * orderDto.quantity;
      console.log('55 ke neeche', totalCost);
      // Check if user has sufficient funds
      const hasFunds = await this.fundsService.checkFunds(
        orderDto.userId,
        totalCost,
      );

      if (!hasFunds) {
        const fundDetails = await this.fundsService.getFundDetails(
          orderDto.userId,
        );
        throw new Error(
          `Insufficient funds. Required: $${totalCost.toFixed(2)}, Available: $${fundDetails.availableFunds.toFixed(2)}`,
        );
      }
    }

    // Generate symbol if not provided
    if (!orderDto.symbol) {
      orderDto.symbol = await this.productMarketService.generateProductSymbol(
        orderDto.productId,
      );
    }

    // For market orders, determine the execution price
    if (orderDto.orderType === 'MARKET') {
      const marketPrice = await this.getMarketPrice(
        orderDto.symbol,
        orderDto.side,
      );
      if (!marketPrice) {
        throw new Error('No market price available for market order');
      }
      orderDto.price = marketPrice;
    }

    // For SELL orders, extract location from product listing if not provided
    let orderLocation = orderDto.location;
    if (
      orderDto.side === 'SELL' &&
      orderDto.productListingId &&
      !orderLocation
    ) {
      const listingLocation = await this.getLocationFromListing(
        orderDto.productListingId,
      );
      orderLocation = listingLocation;
    }

    // Create order object
    const orderData = {
      ...orderDto,
      userId: new Types.ObjectId(orderDto.userId),
      productId: new Types.ObjectId(orderDto.productId),
      productListingId: orderDto.productListingId
        ? new Types.ObjectId(orderDto.productListingId)
        : undefined,
      filledQuantity: 0,
      remainingQuantity: orderDto.quantity,
      location: orderLocation,
    };

    // Save to MongoDB
    const order = await this.orderModel.create(orderData);

    // For sell orders, reserve inventory
    if (orderDto.side === 'SELL') {
      // Reserve from seller's inventory using centralized service
      await this.sellerInventoryService.reserveInventory(
        orderDto.userId,
        orderDto.productId,
        orderDto.quantity,
      );
    }

    // For buy orders, reserve funds
    if (orderDto.side === 'BUY' && orderDto.price) {
      const totalCost = orderDto.price * orderDto.quantity;
      await this.fundsService.reserveFunds(
        orderDto.userId,
        totalCost,
        order._id.toString(),
        `Funds reserved for buy order: ${orderDto.quantity} units @ $${orderDto.price}`,
      );
    }

    // Handle market orders immediately
    if (orderDto.orderType === 'MARKET') {
      await this.executeMarketOrder(order);
    } else {
      // Handle limit orders - add to order book and try to match
      console.log(
        'Adding limit order to order book:',
        order._id,
        'symbol:',
        orderDto.symbol,
      );
      await OrderBookManager.addOrder({
        ...order.toObject(),
        symbol: orderDto.symbol,
      });

      // Try to match immediately after placing order
      console.log('Attempting to match orders for symbol:', orderDto.symbol);
      try {
        // Add small delay to prevent race conditions
        await new Promise((resolve) => setTimeout(resolve, 100));
        await this.match(orderDto.symbol);
        console.log('Matching completed for symbol:', orderDto.symbol);
      } catch (matchError) {
        console.error('Error during automatic matching:', matchError.message);
        console.error('Order was placed successfully but matching failed');
        // Don't throw error - order placement should succeed even if matching fails
      }
    }

    // Broadcast WebSocket updates for new order
    try {
      await this.orderbookGateway.broadcastOrderbookUpdate(orderDto.symbol);
    } catch (error) {
      console.warn(
        'Failed to broadcast orderbook update for new order:',
        error.message,
      );
    }

    return order;
  }

  async getMarketPrice(
    symbol: string,
    side: 'BUY' | 'SELL',
  ): Promise<number | null> {
    console.log('🔍 Checking market price:', {
      symbol,
      side,
      timestamp: new Date().toISOString(),
    });

    // For market buy orders, get the best ask (lowest sell price)
    // For market sell orders, get the best bid (highest buy price)
    const oppositeSide = side === 'BUY' ? 'SELL' : 'BUY';
    const bestOpposite = await OrderBookManager.getTopOrder(
      symbol,
      oppositeSide,
    );

    const price = bestOpposite ? bestOpposite.price : null;
    console.log('📊 Market price result:', {
      symbol,
      requestedSide: side,
      matchingSide: oppositeSide,
      price,
      orderId: bestOpposite?._id,
      timestamp: new Date().toISOString(),
    });

    return price;
  }

  /**
   * Get location from product listing for SELL orders
   */
  private async getLocationFromListing(
    productListingId: string,
  ): Promise<string | null> {
    try {
      const ProductListingModel = this.orderModel.db.model('ProductListing');
      const listing = await ProductListingModel.findById(productListingId)
        .populate('storageUnit', 'address.city address.state address.country')
        .exec();

      if (!listing || !listing.storageUnit) {
        console.warn(`No storage unit found for listing ${productListingId}`);
        return null;
      }

      // Create location string from storage unit address
      const address = listing.storageUnit.address;
      return `${address.city}, ${address.state || ''}, ${address.country}`.trim();
    } catch (error) {
      console.error(
        `Error getting location from listing ${productListingId}:`,
        error,
      );
      return null;
    }
  }

  async executeMarketOrder(order: any) {
    let remainingQuantity = order.remainingQuantity;

    while (remainingQuantity > 0) {
      // Use location-based matching to find the best opposite order
      const bestOpposite = await OrderBookManager.findBestMatch(order);
      if (!bestOpposite) break; // No more orders to match against

      const tradeQty = Math.min(
        remainingQuantity,
        bestOpposite.remainingQuantity,
      );
      const tradePrice = bestOpposite.price;

      // Execute the trade
      await this.executeTrade(order, bestOpposite, tradePrice, tradeQty);

      remainingQuantity -= tradeQty;

      // Update the opposite order
      bestOpposite.remainingQuantity -= tradeQty;
      bestOpposite.filledQuantity += tradeQty;

      if (bestOpposite.remainingQuantity === 0) {
        await OrderBookManager.removeOrder(bestOpposite);
        await this.orderModel.updateOne(
          { _id: bestOpposite._id },
          {
            $set: {
              status: 'FILLED',
              remainingQuantity: 0,
              filledQuantity: bestOpposite.quantity,
            },
          },
        );
      } else {
        await OrderBookManager.removeOrder(bestOpposite);
        await OrderBookManager.addOrder(bestOpposite);
        await this.orderModel.updateOne(
          { _id: bestOpposite._id },
          {
            $set: {
              status: 'PARTIALLY_FILLED',
              remainingQuantity: bestOpposite.remainingQuantity,
              filledQuantity: bestOpposite.filledQuantity,
            },
          },
        );
      }
    }

    // Update market order status
    const finalStatus = remainingQuantity === 0 ? 'FILLED' : 'PARTIALLY_FILLED';
    const filledQty = order.quantity - remainingQuantity;

    await this.orderModel.updateOne(
      { _id: order._id },
      {
        $set: {
          status: finalStatus,
          remainingQuantity: remainingQuantity,
          filledQuantity: filledQty,
        },
      },
    );
  }

  async executeTrade(
    buyOrder: any,
    sellOrder: any,
    price: number,
    quantity: number,
  ) {
    try {
      console.log('🤝 Executing trade:', {
        buyOrderId: buyOrder?._id,
        sellOrderId: sellOrder?._id,
        price,
        quantity,
        timestamp: new Date().toISOString(),
      });

      // CRITICAL: Verify Redis before executing trades
      try {
        await this.verifyRedisConnection();
      } catch (error) {
        console.error('❌ CRITICAL: Cannot execute trade - Redis unavailable', {
          buyOrderId: buyOrder?._id,
          sellOrderId: sellOrder?._id,
          error: error.message,
        });
        throw new Error(
          `Trade execution blocked: Redis unavailable - ${error.message}`,
        );
      }

      // Add validation to prevent null order issues
      if (!buyOrder || !sellOrder) {
        console.error('❌ CRITICAL ERROR: null order passed to executeTrade', {
          buyOrder: buyOrder
            ? {
                id: buyOrder._id,
                side: buyOrder.side,
                price: buyOrder.price,
                remainingQty: buyOrder.remainingQuantity,
              }
            : null,
          sellOrder: sellOrder
            ? {
                id: sellOrder._id,
                side: sellOrder.side,
                price: sellOrder.price,
                remainingQty: sellOrder.remainingQuantity,
              }
            : null,
          price,
          quantity,
          timestamp: new Date().toISOString(),
        });
        throw new Error('Cannot execute trade with null orders');
      }

      // Ensure we have the correct buy and sell orders
      const actualBuyOrder = buyOrder.side === 'BUY' ? buyOrder : sellOrder;
      const actualSellOrder = buyOrder.side === 'SELL' ? buyOrder : sellOrder;

      // Check if a trade already exists for these orders to prevent duplicates
      const existingTrade = await this.tradeModel.findOne({
        buyOrderId: new Types.ObjectId(actualBuyOrder._id),
        sellOrderId: new Types.ObjectId(actualSellOrder._id),
        price: price,
        quantity: quantity,
      });

      if (existingTrade) {
        console.warn('❌ DUPLICATE TRADE DETECTED - Trade already exists:', {
          tradeId: existingTrade._id,
          buyOrderId: actualBuyOrder._id,
          sellOrderId: actualSellOrder._id,
          price,
          quantity,
        });
        throw new Error('Duplicate trade prevented');
      }

      const trade = await this.tradeModel.create({
        buyOrderId: new Types.ObjectId(actualBuyOrder._id),
        sellOrderId: new Types.ObjectId(actualSellOrder._id),
        price: price,
        quantity: quantity,
        symbol: buyOrder.symbol || sellOrder.symbol,
        productId: new Types.ObjectId(
          buyOrder.productId || sellOrder.productId,
        ),
      });

      console.log('✅ NEW TRADE CREATED:', {
        tradeId: trade._id,
        buyOrderId: actualBuyOrder._id,
        sellOrderId: actualSellOrder._id,
        price,
        quantity,
        symbol: trade.symbol,
      });

      // Process fund spending for the buyer
      try {
        const tradeCost = price * quantity;
        console.log('💰 Processing payment:', {
          tradeId: trade._id.toString(),
          buyer: actualBuyOrder.userId.toString(),
          amount: tradeCost,
          details: `${quantity} units @ $${price}`,
          timestamp: new Date().toISOString(),
        });

        await this.fundsService.spendFunds(
          actualBuyOrder.userId.toString(),
          tradeCost,
          trade._id.toString(),
          `Trade executed: ${quantity} units @ $${price}`,
        );

        console.log('✅ Payment processed successfully');
      } catch (error) {
        console.error('❌ Payment processing failed:', {
          error: error.message,
          tradeId: trade._id.toString(),
          buyer: actualBuyOrder.userId.toString(),
          amount: price * quantity,
          timestamp: new Date().toISOString(),
        });
      }

      // Confirm the sale - convert reserved inventory to sold
      let storageAllocations: any[] = [];
      let consolidatedAllocations: any[] = [];
      try {
        console.log('📦 Processing inventory transfer:', {
          tradeId: trade._id.toString(),
          seller: actualSellOrder.userId.toString(),
          productId: actualSellOrder.productId.toString(),
          quantity,
          timestamp: new Date().toISOString(),
        });

        storageAllocations = await this.sellerInventoryService.confirmSale(
          actualSellOrder.userId.toString(),
          actualSellOrder.productId.toString(),
          quantity,
        );

        console.log('✅ Inventory transfer completed:', {
          tradeId: trade._id.toString(),
          storageCount: storageAllocations.length,
          allocations: storageAllocations.map((alloc) => ({
            storageId: alloc.storageUnitId,
            quantity: alloc.quantity,
          })),
          timestamp: new Date().toISOString(),
        });

        // CONSOLIDATE ALLOCATIONS BY STORAGE UNIT
        consolidatedAllocations =
          this.consolidateByStorageUnit(storageAllocations);
        console.log(
          '📦 Using consolidated storage allocations for atomic orders',
        );
      } catch (error) {
        console.error('❌ Inventory transfer failed:', {
          error: error.message,
          tradeId: trade._id.toString(),
          seller: actualSellOrder.userId.toString(),
          productId: actualSellOrder.productId.toString(),
          timestamp: new Date().toISOString(),
        });
      }

      // Broadcast WebSocket updates
      try {
        // Broadcast trade update
        await this.orderbookGateway.broadcastTradeUpdate(trade.symbol, {
          _id: trade._id,
          buyOrderId: trade.buyOrderId,
          sellOrderId: trade.sellOrderId,
          price: trade.price,
          quantity: trade.quantity,
          symbol: trade.symbol,
          productId: trade.productId,
        });

        // Broadcast orderbook update (since order quantities changed)
        await this.orderbookGateway.broadcastOrderbookUpdate(trade.symbol);

        // Broadcast market stats update
        await this.orderbookGateway.broadcastMarketStatsUpdate(trade.symbol);
      } catch (error) {
        console.warn('Failed to broadcast WebSocket updates:', error.message);
      }

      // Auto-create atomic orders (consolidated per storage unit)
      try {
        if (consolidatedAllocations && consolidatedAllocations.length > 0) {
          // Create consolidated atomic orders for each storage unit
          for (const consolidatedAllocation of consolidatedAllocations) {
            // Fetch complete storage unit details
            const storageUnit = await this.storageUnitService.findOne(
              consolidatedAllocation.storageUnitId,
            );

            console.log('📦 Consolidated storage unit details:', {
              id: storageUnit._id,
              storeId: storageUnit.storeId,
              location: storageUnit.address.city,
              type: storageUnit.type,
              totalQuantity: consolidatedAllocation.totalQuantity,
              fromListings: consolidatedAllocation.originalAllocations.length,
            });

            const atomicOrderData = {
              tradeId: trade._id.toString(),
              buyOrderId: actualBuyOrder._id.toString(),
              sellOrderId: actualSellOrder._id.toString(),
              buyer: actualBuyOrder.userId.toString(),
              buyerModel: actualBuyOrder.userModel || 'User',
              seller: actualSellOrder.userId.toString(),
              sellerModel: actualSellOrder.userModel || 'User',
              symbol: trade.symbol,
              quantity: consolidatedAllocation.totalQuantity, // Consolidated quantity
              price: trade.price,
              storageUnit: storageUnit._id.toString(),
              warehouseLocation: this.formatLocation(storageUnit.address),
              sellerWarehouse: storageUnit.storeId,
              sellerStorageUnit: storageUnit._id.toString(),
              consolidatedFrom: consolidatedAllocation.originalAllocations, // Track original splits
              notes: `Consolidated order: ${consolidatedAllocation.totalQuantity} units from ${consolidatedAllocation.originalAllocations.length} listings in storage ${storageUnit.storeId} (${storageUnit.address.city})`,
            };

            await this.atomicOrderService.createFromTrade(atomicOrderData);
            console.log(
              `✅ Consolidated atomic order created: ${consolidatedAllocation.totalQuantity} units from storage ${storageUnit.storeId} in ${storageUnit.address.city} (consolidated from ${consolidatedAllocation.originalAllocations.length} listings)`,
            );
          }
        } else {
          // Fallback to single atomic order if no consolidated storage allocations
          console.warn(
            '⚠️ No consolidated storage allocations found, creating fallback atomic order...',
          );

          const storageUnitId =
            actualSellOrder.productListingId?.toString() || 'default';
          let storageUnit;

          try {
            storageUnit = await this.storageUnitService.findOne(storageUnitId);
          } catch (error) {
            console.warn(
              `❌ Could not find storage unit ${storageUnitId}, using fallback values`,
            );
            storageUnit = {
              _id: 'default',
              storeId: 'DEFAULT_WH',
              address: {
                city: 'Mumbai',
                state: 'Maharashtra',
                country: 'India',
              },
              type: 'warehouse',
            };
          }

          const atomicOrderData = {
            tradeId: trade._id.toString(),
            buyOrderId: actualBuyOrder._id.toString(),
            sellOrderId: actualSellOrder._id.toString(),
            buyer: actualBuyOrder.userId.toString(),
            buyerModel: actualBuyOrder.userModel || 'User',
            seller: actualSellOrder.userId.toString(),
            sellerModel: actualSellOrder.userModel || 'User',
            symbol: trade.symbol,
            quantity: trade.quantity,
            price: trade.price,
            storageUnit: storageUnit._id.toString(),
            warehouseLocation: this.formatLocation(storageUnit.address),
            sellerWarehouse: storageUnit.storeId,
            sellerStorageUnit: storageUnit._id.toString(),
            notes: `Fallback atomic order - single storage: ${storageUnit.storeId} at ${new Date().toISOString()}`,
          };

          await this.atomicOrderService.createFromTrade(atomicOrderData);
          console.log(
            `✅ Fallback atomic order created for trade ${trade._id} - Storage: ${storageUnit.storeId}`,
          );
        }
      } catch (error) {
        console.warn(
          `❌ Failed to create atomic order(s) for trade ${trade._id}:`,
          error.message,
        );
        // Don't throw - atomic order creation failure shouldn't break trade execution
      }

      // NOTE: Order status flows are NOT created here for partial trades
      // They will be created only when the buyer's order is fully filled
      // in the main matching logic to avoid multiple status flows for partial fills

      return trade;
    } catch (error) {
      // Handle duplicate trade attempts
      if (error.code === 11000) {
        console.warn('Duplicate trade prevented:', error.message);
        return null; // Trade already exists, continue execution
      }
      throw error; // Re-throw other errors
    }
  }

  /**
   * Consolidate storage allocations by storage unit
   * Combines multiple allocations from the same storage unit into single shipments
   */
  private consolidateByStorageUnit(storageAllocations: any[]): any[] {
    const storageMap = new Map();

    console.log('🔧 Consolidating storage allocations:', {
      originalCount: storageAllocations.length,
      allocations: storageAllocations.map((a) => ({
        storageUnitId: a.storageUnitId,
        quantity: a.quantity,
        listingId: a.listingId,
      })),
    });

    // Group allocations by storage unit
    storageAllocations.forEach((allocation) => {
      const storageUnitId = allocation.storageUnitId;

      if (!storageMap.has(storageUnitId)) {
        storageMap.set(storageUnitId, {
          storageUnitId,
          totalQuantity: 0,
          originalAllocations: [],
        });
      }

      const consolidated = storageMap.get(storageUnitId);
      consolidated.totalQuantity += allocation.quantity;
      consolidated.originalAllocations.push({
        listingId: allocation.listingId,
        quantity: allocation.quantity,
        sellerId: allocation.sellerId || allocation.userId,
      });
    });

    const result = Array.from(storageMap.values());

    console.log('✅ Storage consolidation complete:', {
      originalAllocations: storageAllocations.length,
      consolidatedGroups: result.length,
      consolidatedData: result.map((r) => ({
        storageUnitId: r.storageUnitId,
        totalQuantity: r.totalQuantity,
        fromListings: r.originalAllocations.length,
      })),
    });

    return result;
  }

  /**
   * Format storage unit address for display
   */
  private formatLocation(address: any): string {
    if (!address) return 'Unknown Location';

    const parts = [address.city, address.state, address.country].filter(
      (part) => part && part.trim(),
    );

    return parts.join(', ');
  }

  /**
   * Verify Redis connection before allowing matching operations
   * This prevents matching when Redis is unavailable, maintaining data consistency
   */
  private async verifyRedisConnection(): Promise<void> {
    try {
      // Test Redis connectivity by checking if we can access OrderBookManager
      const testSymbol = 'HEALTH_CHECK';
      await OrderBookManager.getAvailableLocations(testSymbol, 'BUY');

      console.log('✅ Redis health check passed');
    } catch (error) {
      console.error('❌ Redis health check failed:', error.message);

      // Disable matching engine as safety measure
      this.matchingEnabled = false;
      console.error(
        '🚨 EMERGENCY: Matching engine disabled due to Redis failure',
      );

      throw new Error(`Redis health check failed: ${error.message}`);
    }
  }

  async match(symbol: string) {
    console.log(`🔄 LOCATION-BASED MATCH STARTED for symbol: ${symbol}`);

    // Circuit breaker - disable matching if issues detected
    if (!this.matchingEnabled) {
      console.log('❌ Matching engine disabled - skipping match for', symbol);
      return;
    }

    // CRITICAL: Check Redis connectivity before matching
    try {
      await this.verifyRedisConnection();
    } catch (error) {
      console.error(
        '❌ CRITICAL: Redis connection failed - BLOCKING MATCHING',
        {
          symbol,
          error: error.message,
          timestamp: new Date().toISOString(),
        },
      );
      throw new Error(`Matching blocked: Redis unavailable - ${error.message}`);
    }

    // Prevent concurrent matching on the same symbol
    if (this.matchingInProgress.has(symbol)) {
      console.log(
        `⏳ Matching already in progress for ${symbol} - skipping duplicate call`,
      );
      return;
    }

    this.matchingInProgress.add(symbol);
    console.log(
      '✅ Matching engine is enabled and Redis is connected, proceeding...',
    );

    try {
      let iterations = 0;
      const MAX_ITERATIONS = 5; // Increased for location-based matching

      while (iterations < MAX_ITERATIONS) {
        iterations++;
        console.log(
          `🔍 Location-based match iteration ${iterations} for ${symbol}...`,
        );

        // Get all available locations for buy and sell orders
        const buyLocations = await OrderBookManager.getAvailableLocations(
          symbol,
          'BUY',
        );
        const sellLocations = await OrderBookManager.getAvailableLocations(
          symbol,
          'SELL',
        );

        // Also check for location-less buy orders
        const locationlessBuyOrder = await OrderBookManager.getTopOrder(
          symbol,
          'BUY',
        );

        console.log(
          `Available locations - Buy: [${buyLocations.join(', ')}], Sell: [${sellLocations.join(', ')}]`,
        );

        if (locationlessBuyOrder) {
          console.log(
            `📍 Found location-less buy order: ${locationlessBuyOrder._id}`,
          );
        }

        let matchFound = false;

        // FIRST: Handle location-less buy orders (they can match with any sell location)
        if (locationlessBuyOrder) {
          console.log(
            `🌐 Processing location-less buy order - searching all sell locations`,
          );

          // Find best sell order across all locations
          let bestSellOrder = null;
          let bestSellPrice = Infinity;
          let bestSellLocation = null;

          for (const sellLocation of sellLocations) {
            const topSell = await OrderBookManager.getTopOrder(
              symbol,
              'SELL',
              sellLocation,
            );
            if (
              topSell &&
              topSell.price < bestSellPrice &&
              locationlessBuyOrder.price >= topSell.price
            ) {
              bestSellOrder = topSell;
              bestSellPrice = topSell.price;
              bestSellLocation = sellLocation;
            }
          }

          if (bestSellOrder) {
            console.log(
              `💰 Location-less buy matched with sell from ${bestSellLocation} at price ${bestSellPrice}`,
            );
            await this.executeLocationBasedTrade(
              locationlessBuyOrder,
              bestSellOrder,
            );
            matchFound = true;
          } else {
            console.log(
              `❌ No matching sell orders found for location-less buy order`,
            );
          }
        }

        // SECOND: For each buy location, try to find matching sell orders (existing logic)
        if (!matchFound) {
          for (const buyLocation of buyLocations) {
            const bestBuy = await OrderBookManager.getTopOrder(
              symbol,
              'BUY',
              buyLocation,
            );
            if (!bestBuy) continue;

            // Check if buy order has a location specified
            if (bestBuy.location) {
              // Buy order has location - prioritize same location first
              console.log(`🏠 Buy order has location: ${bestBuy.location}`);

              // First, try to match within the same location
              const sameCitySell = await OrderBookManager.getTopOrder(
                symbol,
                'SELL',
                bestBuy.location,
              );
              if (sameCitySell && bestBuy.price >= sameCitySell.price) {
                console.log(
                  `🎯 Same-location match found in ${bestBuy.location}`,
                );
                await this.executeLocationBasedTrade(bestBuy, sameCitySell);
                matchFound = true;
                break;
              }

              // If no same-location match, try other locations sorted by best price
              const sellOrdersByLocation =
                await OrderBookManager.getBestOrdersByLocation(
                  symbol,
                  'SELL',
                  bestBuy.location,
                );

              for (const {
                location: sellLocation,
                order: sellOrder,
              } of sellOrdersByLocation) {
                if (bestBuy.price >= sellOrder.price) {
                  console.log(
                    `🌍 Cross-location match: Buy from ${bestBuy.location} → Sell from ${sellLocation}`,
                  );
                  await this.executeLocationBasedTrade(bestBuy, sellOrder);
                  matchFound = true;
                  break;
                }
              }
            } else {
              // Buy order has NO location - find best price across ALL locations
              console.log(
                `🌐 Buy order has no location - searching all locations for best price`,
              );

              // Get all sell orders across all locations sorted by best price
              let bestSellOrder = null;
              let bestSellPrice = Infinity;
              let bestSellLocation = null;

              for (const sellLocation of sellLocations) {
                const topSell = await OrderBookManager.getTopOrder(
                  symbol,
                  'SELL',
                  sellLocation,
                );
                if (
                  topSell &&
                  topSell.price < bestSellPrice &&
                  bestBuy.price >= topSell.price
                ) {
                  bestSellOrder = topSell;
                  bestSellPrice = topSell.price;
                  bestSellLocation = sellLocation;
                }
              }

              if (bestSellOrder) {
                console.log(
                  `💰 Best price match: Buy (no location) → Sell from ${bestSellLocation} at ${bestSellPrice}`,
                );
                await this.executeLocationBasedTrade(bestBuy, bestSellOrder);
                matchFound = true;
                break;
              }
            }

            if (matchFound) break;
          }
        }

        if (!matchFound) {
          console.log('No location-based matches found, exiting loop');
          break;
        }
      }

      if (iterations >= MAX_ITERATIONS) {
        console.warn(
          `🚨 Match loop reached maximum iterations (${MAX_ITERATIONS}) for symbol ${symbol}`,
        );
      }

      console.log(
        `🏁 LOCATION-BASED MATCH COMPLETED for ${symbol} after ${iterations} iterations`,
      );
    } catch (error) {
      console.error(
        `❌ Error during location-based matching for ${symbol}:`,
        error.message,
      );
      throw error;
    } finally {
      // Always remove the symbol from the matching progress set
      this.matchingInProgress.delete(symbol);
      console.log(`🧹 Matching cleanup completed for ${symbol}`);
    }
  }

  /**
   * Execute a location-based trade between two orders
   */
  private async executeLocationBasedTrade(buyOrder: any, sellOrder: any) {
    const tradeQty = Math.min(
      buyOrder.remainingQuantity,
      sellOrder.remainingQuantity,
    );
    const tradePrice = sellOrder.price; // Use sell order price (passive order)

    console.log(`🔄 Executing location-based trade:`, {
      buyLocation: buyOrder.location,
      sellLocation: sellOrder.location,
      quantity: tradeQty,
      price: tradePrice,
      buyOrderId: buyOrder._id,
      sellOrderId: sellOrder._id,
    });

    // Execute the actual trade
    await this.executeTrade(buyOrder, sellOrder, tradePrice, tradeQty);

    // Update order quantities
    buyOrder.filledQuantity += tradeQty;
    buyOrder.remainingQuantity -= tradeQty;
    sellOrder.filledQuantity += tradeQty;
    sellOrder.remainingQuantity -= tradeQty;

    // Update orders in database
    await Promise.all([
      this.orderModel.updateOne(
        { _id: new Types.ObjectId(buyOrder._id) },
        {
          $set: {
            filledQuantity: buyOrder.filledQuantity,
            remainingQuantity: buyOrder.remainingQuantity,
            status:
              buyOrder.remainingQuantity === 0 ? 'FILLED' : 'PARTIALLY_FILLED',
          },
        },
      ),
      this.orderModel.updateOne(
        { _id: new Types.ObjectId(sellOrder._id) },
        {
          $set: {
            filledQuantity: sellOrder.filledQuantity,
            remainingQuantity: sellOrder.remainingQuantity,
            status:
              sellOrder.remainingQuantity === 0 ? 'FILLED' : 'PARTIALLY_FILLED',
          },
        },
      ),
    ]);

    // Update Redis orderbook
    await OrderBookManager.removeOrder(buyOrder);
    await OrderBookManager.removeOrder(sellOrder);

    // Re-add orders if they have remaining quantity
    if (buyOrder.remainingQuantity > 0) {
      await OrderBookManager.addOrder(buyOrder);
    }
    if (sellOrder.remainingQuantity > 0) {
      await OrderBookManager.addOrder(sellOrder);
    }

    // CRITICAL: Create order status flow ONLY when buyer's order is FULLY FILLED
    if (buyOrder.remainingQuantity === 0) {
      try {
        console.log(
          `🎯 Buyer's order fully filled - creating order status flow for order ${buyOrder._id}`,
        );

        // Get all trades for this buy order to create consolidated order status
        const allTradesForBuyOrder = await this.tradeModel
          .find({
            buyOrderId: new Types.ObjectId(buyOrder._id),
          })
          .populate('sellOrderId');

        console.log(
          `📊 Found ${allTradesForBuyOrder.length} trades for completed buy order ${buyOrder._id}`,
        );

        // Group trades by location to determine if we need multiple order status flows
        const tradesByLocation = new Map();

        for (const trade of allTradesForBuyOrder) {
          const sellOrder = trade.sellOrderId as any;
          const location = sellOrder?.location || 'Unknown';

          if (!tradesByLocation.has(location)) {
            tradesByLocation.set(location, {
              trades: [],
              totalQuantity: 0,
              sellers: new Set(),
              storageUnits: new Set(),
            });
          }

          const locationData = tradesByLocation.get(location);
          locationData.trades.push(trade);
          locationData.totalQuantity += trade.quantity;
          locationData.sellers.add(sellOrder?.userId?.toString());
          locationData.storageUnits.add(
            sellOrder?.productListingId?.toString(),
          );
        }

        // Create one order status flow per location
        for (const [location, locationData] of tradesByLocation.entries()) {
          const orderStatusData = {
            tradeId: locationData.trades[0]._id.toString(), // Reference first trade
            buyOrderId: buyOrder._id.toString(),
            sellOrderId: locationData.trades[0].sellOrderId._id.toString(), // Primary seller
            symbol: buyOrder.symbol,
            quantity: locationData.totalQuantity,
            price: locationData.trades[0].price, // Use first trade price (they should be same)
            buyer: buyOrder.userId.toString(),
            buyerModel: buyOrder.userModel || 'User',
            seller: locationData.trades[0].sellOrderId.userId.toString(),
            sellerModel: locationData.trades[0].sellOrderId.userModel || 'User',
            storageUnitId: Array.from(locationData.storageUnits).join(','),
            listingId: Array.from(locationData.storageUnits).join(','),
            notes: `Consolidated fulfillment from ${location}: ${locationData.totalQuantity} units from ${locationData.sellers.size} sellers in ${locationData.storageUnits.size} storage units`,
          };

          await this.orderStatusService.createFromTrade(orderStatusData);
          console.log(
            `✅ Order status flow created for completed order ${buyOrder._id} from ${location} (${locationData.totalQuantity} units from ${locationData.sellers.size} sellers)`,
          );
        }
      } catch (error) {
        console.error(
          `❌ Failed to create order status flow for completed order ${buyOrder._id}:`,
          error.message,
        );
        // Don't throw - order completion should succeed even if status flow creation fails
      }
    }

    console.log(
      `✅ Location-based trade completed: ${tradeQty} units at ${tradePrice} (${buyOrder.location} ↔ ${sellOrder.location})`,
    );
  }

  async cancelOrder(orderId: string) {
    const order = await this.orderModel.findById(orderId);

    if (!order) {
      throw new Error('Order not found');
    }

    if (order.status === 'FILLED' || order.status === 'CANCELLED') {
      throw new Error('Cannot cancel order in current status');
    }

    // Remove from orderbook
    await OrderBookManager.removeOrder(order);

    // If it's a sell order with remaining quantity, release inventory
    if (order.side === 'SELL' && order.remainingQuantity > 0) {
      try {
        await this.sellerInventoryService.releaseInventory(
          order.userId.toString(),
          order.productId.toString(),
          order.remainingQuantity,
        );
      } catch (error) {
        console.warn(
          'Failed to release inventory during cancellation:',
          error.message,
        );
      }
    }

    // If it's a buy order with remaining quantity, release funds
    if (order.side === 'BUY' && order.remainingQuantity > 0) {
      try {
        const remainingCost = order.price * order.remainingQuantity;
        await this.fundsService.releaseFunds(
          order.userId.toString(),
          remainingCost,
          orderId,
          `Funds released from cancelled buy order`,
        );
      } catch (error) {
        console.warn(
          'Failed to release funds during cancellation:',
          error.message,
        );
      }
    }

    // Update order status
    await this.orderModel.updateOne(
      { _id: orderId },
      { $set: { status: 'CANCELLED' } },
    );

    return { success: true, message: 'Order cancelled successfully' };
  }

  async updateOrder(
    orderId: string,
    updateData: { price?: number; quantity?: number },
    userId?: string,
  ) {
    const order = await this.orderModel.findById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }

    // Verify ownership if userId is provided
    if (userId && order.userId.toString() !== userId) {
      throw new Error('Unauthorized: You can only update your own orders');
    }

    // Only allow updates to OPEN or PARTIALLY_FILLED limit orders
    if (order.orderType !== 'LIMIT') {
      throw new Error('Only limit orders can be updated');
    }

    if (order.status === 'FILLED' || order.status === 'CANCELLED') {
      throw new Error('Cannot update order in current status');
    }

    // Validate update data
    if (updateData.price && updateData.price <= 0) {
      throw new Error('Price must be positive');
    }

    if (updateData.quantity && updateData.quantity <= 0) {
      throw new Error('Quantity must be positive');
    }

    // For partially filled orders, new quantity must be >= filled quantity
    if (updateData.quantity && updateData.quantity < order.filledQuantity) {
      throw new Error(
        'New quantity cannot be less than already filled quantity',
      );
    }

    // Remove current order from Redis order book
    await this.removeOrderFromBook(order);

    // Release current reserved inventory if it's a sell order
    if (order.side === 'SELL' && order.remainingQuantity > 0) {
      try {
        await this.sellerInventoryService.releaseInventory(
          order.userId.toString(),
          order.productId.toString(),
          order.remainingQuantity,
        );
      } catch (error) {
        console.warn(
          'Failed to release inventory during update:',
          error.message,
        );
      }
    }

    // Prepare update fields
    const updateFields: any = {};

    if (updateData.price !== undefined) {
      updateFields.price = updateData.price;
    }

    if (updateData.quantity !== undefined) {
      updateFields.quantity = updateData.quantity;
      updateFields.remainingQuantity =
        updateData.quantity - order.filledQuantity;
    }

    // Update order in database
    await this.orderModel.updateOne({ _id: orderId }, { $set: updateFields });

    // Get updated order
    const updatedOrder = await this.orderModel.findById(orderId);

    // Reserve new inventory if it's a sell order
    if (updatedOrder.side === 'SELL' && updatedOrder.remainingQuantity > 0) {
      try {
        await this.sellerInventoryService.reserveInventory(
          updatedOrder.userId.toString(),
          updatedOrder.productId.toString(),
          updatedOrder.remainingQuantity,
        );
      } catch (error) {
        // If inventory reservation fails, revert the update
        await this.orderModel.updateOne(
          { _id: orderId },
          {
            $set: {
              price: order.price,
              quantity: order.quantity,
              remainingQuantity: order.remainingQuantity,
            },
          },
        );

        // Re-reserve original inventory
        if (order.side === 'SELL' && order.remainingQuantity > 0) {
          await this.sellerInventoryService.reserveInventory(
            order.userId.toString(),
            order.productId.toString(),
            order.remainingQuantity,
          );
        }

        throw new Error(`Insufficient inventory: ${error.message}`);
      }
    }

    // Add updated order back to Redis order book
    await OrderBookManager.addOrder(updatedOrder);

    // Try to match the updated order
    await this.match(updatedOrder.symbol);

    return {
      success: true,
      message: 'Order updated successfully',
      order: updatedOrder,
    };
  }

  async removeOrderFromBook(order: any) {
    try {
      await OrderBookManager.removeOrder(order);
    } catch (error) {
      console.warn('Failed to remove order from book:', error.message);
    }
  }
}

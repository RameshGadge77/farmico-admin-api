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

@Injectable()
export class MatchingService {
  private matchingEnabled = true; // Circuit breaker

  constructor(
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
    private productMarketService: ProductMarketService,
    private sellerInventoryService: SellerInventoryService,
    private fundsService: FundsService,
    @Inject(forwardRef(() => OrderbookGateway))
    private orderbookGateway: OrderbookGateway,
  ) {}

  async placeOrder(orderDto: CreateOrderDto) {
    // Validate market order
    if (orderDto.orderType === 'MARKET' && orderDto.price) {
      throw new Error('Market orders should not specify a price');
    }
    if (orderDto.orderType === 'LIMIT' && !orderDto.price) {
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
    // For market buy orders, get the best ask (lowest sell price)
    // For market sell orders, get the best bid (highest buy price)
    const oppositeSide = side === 'BUY' ? 'SELL' : 'BUY';
    const bestOpposite = await OrderBookManager.getTopOrder(
      symbol,
      oppositeSide,
    );
    return bestOpposite ? bestOpposite.price : null;
  }

  async executeMarketOrder(order: any) {
    const oppositeSide = order.side === 'BUY' ? 'SELL' : 'BUY';
    let remainingQuantity = order.remainingQuantity;

    while (remainingQuantity > 0) {
      const bestOpposite = await OrderBookManager.getTopOrder(
        order.symbol,
        oppositeSide,
      );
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
      // Add validation to prevent null order issues
      if (!buyOrder || !sellOrder) {
        console.error('❌ CRITICAL ERROR: null order passed to executeTrade', {
          buyOrder: buyOrder ? { id: buyOrder._id, side: buyOrder.side } : null,
          sellOrder: sellOrder
            ? { id: sellOrder._id, side: sellOrder.side }
            : null,
          price,
          quantity,
        });
        throw new Error('Cannot execute trade with null orders');
      }

      // Ensure we have the correct buy and sell orders
      const actualBuyOrder = buyOrder.side === 'BUY' ? buyOrder : sellOrder;
      const actualSellOrder = buyOrder.side === 'SELL' ? buyOrder : sellOrder;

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

      // Process fund spending for the buyer
      try {
        const tradeCost = price * quantity;
        await this.fundsService.spendFunds(
          actualBuyOrder.userId.toString(),
          tradeCost,
          trade._id.toString(),
          `Trade executed: ${quantity} units @ $${price}`,
        );
      } catch (error) {
        console.warn('Failed to spend buyer funds:', error.message);
      }

      // Confirm the sale - convert reserved inventory to sold
      try {
        await this.sellerInventoryService.confirmSale(
          actualSellOrder.userId.toString(),
          actualSellOrder.productId.toString(),
          quantity,
        );
      } catch (error) {
        console.warn('Failed to confirm sale in inventory:', error.message);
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

  async match(symbol: string) {
    console.log(`🔄 MATCH STARTED for symbol: ${symbol}`);

    // Circuit breaker - disable matching if issues detected
    if (!this.matchingEnabled) {
      console.log('❌ Matching engine disabled - skipping match for', symbol);
      return;
    }

    console.log('✅ Matching engine is enabled, proceeding...');

    // This method handles limit order matching
    let iterations = 0;
    const MAX_ITERATIONS = 3; // Further reduced to minimize duplicates

    while (iterations < MAX_ITERATIONS) {
      iterations++;

      console.log(`🔍 Match iteration ${iterations} for ${symbol}...`);

      const bestBuy = await OrderBookManager.getTopOrder(symbol, 'BUY');
      const bestSell = await OrderBookManager.getTopOrder(symbol, 'SELL');

      console.log(`Match iteration ${iterations} for ${symbol}:`, {
        bestBuy: bestBuy
          ? {
              price: bestBuy.price,
              qty: bestBuy.remainingQuantity,
              id: bestBuy._id,
            }
          : null,
        bestSell: bestSell
          ? {
              price: bestSell.price,
              qty: bestSell.remainingQuantity,
              id: bestSell._id,
            }
          : null,
      });

      if (!bestBuy || !bestSell) {
        console.log('No matching orders found, exiting loop');
        break;
      }

      // Only match if prices cross (limit order logic)
      if (bestBuy.price < bestSell.price) {
        console.log('Prices do not cross, exiting loop', {
          buyPrice: bestBuy.price,
          sellPrice: bestSell.price,
        });
        break;
      }

      // Match found - determine trade price (typically the passive order's price)
      const tradeQty = Math.min(
        bestBuy.remainingQuantity,
        bestSell.remainingQuantity,
      );
      const tradePrice = bestSell.price; // Price of the resting order

      // Execute the trade (this will create the trade record and handle inventory)
      await this.executeTrade(bestBuy, bestSell, tradePrice, tradeQty);

      // Update filled quantities
      bestBuy.filledQuantity += tradeQty;
      bestBuy.remainingQuantity -= tradeQty;
      bestSell.filledQuantity += tradeQty;
      bestSell.remainingQuantity -= tradeQty;

      // Update orders in MongoDB
      console.log('Updating buy order:', {
        id: bestBuy._id,
        filled: bestBuy.filledQuantity,
        remaining: bestBuy.remainingQuantity,
      });
      const buyUpdateResult = await this.orderModel.updateOne(
        { _id: new Types.ObjectId(bestBuy._id) },
        {
          $set: {
            filledQuantity: bestBuy.filledQuantity,
            remainingQuantity: bestBuy.remainingQuantity,
            status:
              bestBuy.remainingQuantity === 0 ? 'FILLED' : 'PARTIALLY_FILLED',
          },
        },
      );
      console.log('Buy order update result:', buyUpdateResult);

      console.log('Updating sell order:', {
        id: bestSell._id,
        filled: bestSell.filledQuantity,
        remaining: bestSell.remainingQuantity,
      });
      const sellUpdateResult = await this.orderModel.updateOne(
        { _id: new Types.ObjectId(bestSell._id) },
        {
          $set: {
            filledQuantity: bestSell.filledQuantity,
            remainingQuantity: bestSell.remainingQuantity,
            status:
              bestSell.remainingQuantity === 0 ? 'FILLED' : 'PARTIALLY_FILLED',
          },
        },
      );
      console.log('Sell order update result:', sellUpdateResult);

      // Remove or update in Redis
      await OrderBookManager.removeOrder(bestBuy);
      await OrderBookManager.removeOrder(bestSell);

      if (bestBuy.remainingQuantity > 0) {
        await OrderBookManager.addOrder(bestBuy);
      }
      if (bestSell.remainingQuantity > 0) {
        await OrderBookManager.addOrder(bestSell);
      }

      console.log(`Trade executed: ${tradeQty} units at ${tradePrice}`);

      // Break after successful trade to prevent multiple trades in one cycle
      // This helps prevent duplicate trades
      console.log('✅ Trade completed, exiting match cycle');
      break;
    }

    if (iterations >= MAX_ITERATIONS) {
      console.warn(
        `🚨 Match loop reached maximum iterations (${MAX_ITERATIONS}) for symbol ${symbol}`,
      );
    }

    console.log(
      `🏁 MATCH COMPLETED for ${symbol} after ${iterations} iterations`,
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

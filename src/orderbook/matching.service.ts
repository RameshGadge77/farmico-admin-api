import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Order } from './order.schema';
import { Trade } from './trade.schema';
import { OrderBookManager } from './orderbook.manager';
import { CreateOrderDto } from './dto/create-order.dto';

@Injectable()
export class MatchingService {
  constructor(
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
  ) {}

  async placeOrder(orderDto: CreateOrderDto) {
    // Validate market order
    if (orderDto.orderType === 'MARKET' && orderDto.price) {
      throw new Error('Market orders should not specify a price');
    }
    if (orderDto.orderType === 'LIMIT' && !orderDto.price) {
      throw new Error('Limit orders must specify a price');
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

    // Save to MongoDB
    const order = await this.orderModel.create(orderDto);

    // Handle market orders immediately
    if (orderDto.orderType === 'MARKET') {
      await this.executeMarketOrder(order);
    } else {
      // Handle limit orders - add to order book and try to match
      await OrderBookManager.addOrder({
        ...order.toObject(),
        symbol: orderDto.symbol,
      });
      await this.match(orderDto.symbol);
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
    let remainingQuantity = order.quantity;

    while (remainingQuantity > 0) {
      const bestOpposite = await OrderBookManager.getTopOrder(
        order.symbol,
        oppositeSide,
      );
      if (!bestOpposite) break; // No more orders to match against

      const tradeQty = Math.min(remainingQuantity, bestOpposite.quantity);
      const tradePrice = bestOpposite.price;

      // Execute the trade
      await this.executeTrade(order, bestOpposite, tradePrice, tradeQty);

      remainingQuantity -= tradeQty;

      // Update the opposite order
      bestOpposite.quantity -= tradeQty;
      if (bestOpposite.quantity === 0) {
        await OrderBookManager.removeOrder(bestOpposite);
        await this.orderModel.updateOne(
          { _id: bestOpposite._id },
          {
            $set: {
              status: 'FILLED',
              quantity: 0,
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
              quantity: bestOpposite.quantity,
            },
          },
        );
      }
    }

    // Update market order status
    const finalStatus = remainingQuantity === 0 ? 'FILLED' : 'PARTIALLY_FILLED';
    await this.orderModel.updateOne(
      { _id: order._id },
      {
        $set: {
          status: finalStatus,
          quantity: remainingQuantity,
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
    await this.tradeModel.create({
      buyOrderId: buyOrder.side === 'BUY' ? buyOrder._id : sellOrder._id,
      sellOrderId: buyOrder.side === 'SELL' ? buyOrder._id : sellOrder._id,
      price: price,
      quantity: quantity,
    });
  }

  async match(symbol: string) {
    // This method handles limit order matching
    while (true) {
      const bestBuy = await OrderBookManager.getTopOrder(symbol, 'BUY');
      const bestSell = await OrderBookManager.getTopOrder(symbol, 'SELL');
      if (!bestBuy || !bestSell) break;

      // Only match if prices cross (limit order logic)
      if (bestBuy.price < bestSell.price) break;

      // Match found - determine trade price (typically the passive order's price)
      const tradeQty = Math.min(bestBuy.quantity, bestSell.quantity);
      const tradePrice = bestSell.price; // Price of the resting order

      // Record trade in MongoDB
      await this.tradeModel.create({
        buyOrderId: bestBuy._id,
        sellOrderId: bestSell._id,
        price: tradePrice,
        quantity: tradeQty,
      });

      // Update orders in MongoDB
      await this.orderModel.updateOne(
        { _id: bestBuy._id },
        {
          $inc: { quantity: -tradeQty },
          $set: {
            status:
              tradeQty === bestBuy.quantity ? 'FILLED' : 'PARTIALLY_FILLED',
          },
        },
      );
      await this.orderModel.updateOne(
        { _id: bestSell._id },
        {
          $inc: { quantity: -tradeQty },
          $set: {
            status:
              tradeQty === bestSell.quantity ? 'FILLED' : 'PARTIALLY_FILLED',
          },
        },
      );

      // Remove or update in Redis
      await OrderBookManager.removeOrder(bestBuy);
      await OrderBookManager.removeOrder(bestSell);

      if (bestBuy.quantity > tradeQty) {
        bestBuy.quantity -= tradeQty;
        await OrderBookManager.addOrder(bestBuy);
      }
      if (bestSell.quantity > tradeQty) {
        bestSell.quantity -= tradeQty;
        await OrderBookManager.addOrder(bestSell);
      }
    }
  }

  async removeOrderFromBook(order: any) {
    try {
      await OrderBookManager.removeOrder(order);
    } catch (error) {
      console.warn('Failed to remove order from book:', error.message);
    }
  }
}

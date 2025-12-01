import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Order } from './order.schema';
import { Trade } from './trade.schema';

@Injectable()
@WebSocketGateway({
  cors: {
    origin: '*', // Configure this properly for production
    methods: ['GET', 'POST'],
    credentials: true,
  },
  namespace: '/orderbook',
  // cors: {
  //   origin: '*',
  // },
})
export class OrderbookGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;
  private clients = new Map<string, string[]>();

  private readonly logger = new Logger(OrderbookGateway.name);
  private connectedClients = new Map<string, Socket>();
  private symbolSubscriptions = new Map<string, Set<string>>(); // symbol -> Set of socketIds

  constructor(
    private jwtService: JwtService,
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Trade.name) private tradeModel: Model<Trade>,
  ) {}

  async handleConnection(client: Socket) {
    try {
      // Extract token from handshake
      const token =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization?.split(' ')[1];

      if (!token) {
        this.logger.warn(
          `Client ${client.id} connected without authentication token`,
        );
        client.emit('error', { message: 'Authentication required' });
        client.disconnect();
        return;
      }

      // Verify JWT token
      const payload = await this.jwtService.verifyAsync(token);
      client.data.user = payload;

      this.connectedClients.set(client.id, client);
      this.logger.log(`Client ${client.id} connected as ${payload.email}`);

      client.emit('connected', {
        message: 'Connected to orderbook WebSocket',
        userId: payload.sub,
        email: payload.email,
      });
    } catch (error) {
      this.logger.error(
        `Authentication failed for client ${client.id}:`,
        error.message,
      );
      client.emit('error', { message: 'Invalid authentication token' });
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    this.connectedClients.delete(client.id);

    // Remove from all symbol subscriptions
    for (const [symbol, subscribers] of this.symbolSubscriptions.entries()) {
      subscribers.delete(client.id);
      if (subscribers.size === 0) {
        this.symbolSubscriptions.delete(symbol);
      }
    }

    this.logger.log(`Client ${client.id} disconnected`);
  }

  @SubscribeMessage('subscribe_orderbook')
  handleSubscribeOrderbook(
    @MessageBody() data: { symbol: string },
    @ConnectedSocket() client: Socket,
  ) {
    const { symbol } = data;

    if (!symbol) {
      client.emit('error', { message: 'Symbol is required' });
      return;
    }

    // Add client to symbol subscription
    if (!this.symbolSubscriptions.has(symbol)) {
      this.symbolSubscriptions.set(symbol, new Set());
    }
    this.symbolSubscriptions.get(symbol).add(client.id);

    this.logger.log(
      `Client ${client.id} subscribed to orderbook updates for ${symbol}`,
    );

    // Send initial orderbook data
    this.sendOrderbookUpdate(symbol, client.id);

    client.emit('subscribed', {
      symbol,
      message: `Subscribed to ${symbol} orderbook`,
    });
  }

  @SubscribeMessage('unsubscribe_orderbook')
  handleUnsubscribeOrderbook(
    @MessageBody() data: { symbol: string },
    @ConnectedSocket() client: Socket,
  ) {
    const { symbol } = data;

    if (this.symbolSubscriptions.has(symbol)) {
      this.symbolSubscriptions.get(symbol).delete(client.id);
      if (this.symbolSubscriptions.get(symbol).size === 0) {
        this.symbolSubscriptions.delete(symbol);
      }
    }

    this.logger.log(
      `Client ${client.id} unsubscribed from orderbook updates for ${symbol}`,
    );
    client.emit('unsubscribed', {
      symbol,
      message: `Unsubscribed from ${symbol} orderbook`,
    });
  }

  @SubscribeMessage('subscribe_trades')
  handleSubscribeTrades(
    @MessageBody() data: { symbol: string },
    @ConnectedSocket() client: Socket,
  ) {
    const { symbol } = data;

    if (!symbol) {
      client.emit('error', { message: 'Symbol is required' });
      return;
    }

    // Add to trades subscription (reusing symbol subscriptions map)
    const subscriptionKey = `trades_${symbol}`;
    if (!this.symbolSubscriptions.has(subscriptionKey)) {
      this.symbolSubscriptions.set(subscriptionKey, new Set());
    }
    this.symbolSubscriptions.get(subscriptionKey).add(client.id);

    this.logger.log(
      `Client ${client.id} subscribed to trade updates for ${symbol}`,
    );

    // Send recent trades
    this.sendRecentTrades(symbol, client.id);

    client.emit('subscribed_trades', {
      symbol,
      message: `Subscribed to ${symbol} trades`,
    });
  }

  @SubscribeMessage('get_market_stats')
  async handleGetMarketStats(
    @MessageBody() data: { symbol?: string },
    @ConnectedSocket() client: Socket,
  ) {
    try {
      const { symbol } = data;

      if (symbol) {
        const stats = await this.getMarketStatistics(symbol);
        client.emit('market_stats', { symbol, stats });
      } else {
        // Get stats for all symbols
        const allStats = await this.getAllMarketStatistics();
        client.emit('market_stats_all', { stats: allStats });
      }
    } catch (error) {
      client.emit('error', {
        message: `Failed to get market stats: ${error.message}`,
      });
    }
  }

  // Public methods to broadcast updates
  async broadcastOrderbookUpdate(symbol: string) {
    const subscribers = this.symbolSubscriptions.get(symbol);
    if (!subscribers || subscribers.size === 0) return;

    try {
      const orderbook = await this.getOrderbookData(symbol);

      for (const clientId of subscribers) {
        const client = this.connectedClients.get(clientId);
        if (client) {
          client.emit('orderbook_update', {
            symbol,
            orderbook,
            timestamp: new Date(),
          });
        }
      }
    } catch (error) {
      this.logger.error(
        `Failed to broadcast orderbook update for ${symbol}:`,
        error,
      );
    }
  }

  async broadcastTradeUpdate(symbol: string, trade: any) {
    const subscriptionKey = `trades_${symbol}`;
    const subscribers = this.symbolSubscriptions.get(subscriptionKey);
    if (!subscribers || subscribers.size === 0) return;

    for (const clientId of subscribers) {
      const client = this.connectedClients.get(clientId);
      if (client) {
        client.emit('trade_update', {
          symbol,
          trade: {
            ...trade,
            timestamp: new Date(),
          },
        });
      }
    }
  }

  async broadcastMarketStatsUpdate(symbol: string) {
    // Broadcast to all connected clients (market stats are generally useful to everyone)
    try {
      const stats = await this.getMarketStatistics(symbol);

      for (const [clientId, client] of this.connectedClients) {
        client.emit('market_stats_update', {
          symbol,
          stats,
          timestamp: new Date(),
        });
      }
    } catch (error) {
      this.logger.error(
        `Failed to broadcast market stats for ${symbol}:`,
        error,
      );
    }
  }

  // Private helper methods
  private async sendOrderbookUpdate(symbol: string, clientId?: string) {
    try {
      const orderbook = await this.getOrderbookData(symbol);

      if (clientId) {
        const client = this.connectedClients.get(clientId);
        if (client) {
          client.emit('orderbook_update', {
            symbol,
            orderbook,
            timestamp: new Date(),
          });
        }
      } else {
        await this.broadcastOrderbookUpdate(symbol);
      }
    } catch (error) {
      this.logger.error(
        `Failed to send orderbook update for ${symbol}:`,
        error,
      );
    }
  }

  private async sendRecentTrades(symbol: string, clientId: string) {
    try {
      const client = this.connectedClients.get(clientId);
      if (!client) return;

      // Get recent trades (last 50)
      const trades = await this.tradeModel
        .find({ symbol })
        .sort({ createdAt: -1 })
        .limit(50)
        .exec();

      client.emit('recent_trades', {
        symbol,
        trades: trades.map((trade) => ({
          ...trade.toObject(),
          timestamp: (trade as any).createdAt,
        })),
      });
    } catch (error) {
      this.logger.error(`Failed to send recent trades for ${symbol}:`, error);
    }
  }

  private async getOrderbookData(symbol: string) {
    const maxDepth = 20;

    // Get buy orders (sorted by highest price first)
    const buyOrders = await this.orderModel
      .find({
        symbol,
        side: 'BUY',
        status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
      })
      .sort({ price: -1, createdAt: 1 })
      .limit(maxDepth)
      .select('price quantity filledQuantity remainingQuantity')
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
      .select('price quantity filledQuantity remainingQuantity')
      .exec();

    // Group orders by price level
    const groupOrdersByPrice = (
      orders: any[],
      isDescending: boolean = false,
    ) => {
      const grouped = orders.reduce((acc, order) => {
        const price = order.price;
        const remainingQty =
          order.remainingQuantity ??
          order.quantity - (order.filledQuantity || 0);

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

      result.sort((a, b) =>
        isDescending ? b.price - a.price : a.price - b.price,
      );

      let cumulative = 0;
      return result.map((level) => {
        cumulative += level.quantity;
        return { ...level, cumulative };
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
  }

  private async getMarketStatistics(symbol: string) {
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const oneYearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);

    // Get all trades for this symbol
    const allTrades = await this.tradeModel
      .find({ symbol })
      .sort({ createdAt: -1 })
      .exec();

    const tradesLast24h = allTrades.filter(
      (trade) => (trade as any).createdAt >= oneDayAgo,
    );

    const tradesLast52w = allTrades.filter(
      (trade) => (trade as any).createdAt >= oneYearAgo,
    );

    const lastTrade = allTrades[0];
    const lastPrice = lastTrade ? lastTrade.price : 0;

    const trades24h = tradesLast24h;
    const volume24h = trades24h.reduce((sum, trade) => sum + trade.quantity, 0);
    const prices24h = trades24h.map((trade) => trade.price);
    const high24h = prices24h.length > 0 ? Math.max(...prices24h) : 0;
    const low24h = prices24h.length > 0 ? Math.min(...prices24h) : 0;

    const openPrice =
      trades24h.length > 0 ? trades24h[trades24h.length - 1].price : lastPrice;
    const change24h = lastPrice - openPrice;
    const changePercent24h = openPrice > 0 ? (change24h / openPrice) * 100 : 0;

    const prices52w = tradesLast52w.map((trade) => trade.price);
    const high52w = prices52w.length > 0 ? Math.max(...prices52w) : 0;
    const low52w = prices52w.length > 0 ? Math.min(...prices52w) : 0;

    return {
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
  }

  private async getAllMarketStatistics() {
    const symbols = await this.tradeModel.distinct('symbol');
    const allStats = await Promise.all(
      symbols.map((symbol) => this.getMarketStatistics(symbol)),
    );
    return allStats;
  }

  // @SubscribeMessage('subscribe_price_updates')
  // handleSubscribe(@MessageBody() data: { sku: string }, client: Socket) {
  //   const { sku } = data;
  //   if (!sku) return;
  //   const current = this.clients.get(sku) || [];
  //   if (!current.includes(client.id)) current.push(client.id);
  //   this.clients.set(sku, current);
  //   console.log(`Client ${client.id} subscribed to SKU: ${sku}`);
  // }

  // broadcastPriceUpdate(sku: string, payload: any) {
  //   const subscribers = this.clients.get(sku) || [];
  //   subscribers.forEach((socketId) => {
  //     this.server.to(socketId).emit('tradeUpdate', payload);
  //   });
  // }

  @SubscribeMessage('subscribe_price_updates')
  handleSubscribe(
    @MessageBody() data: { sku: string },
    @ConnectedSocket() client: Socket,
  ) {
    const { sku } = data;
    if (!sku) return;

    const current = this.clients.get(sku) || [];
    if (!current.includes(client.id)) current.push(client.id);
    this.clients.set(sku, current);

    console.log(`Client ${client.id} subscribed to SKU: ${sku}`);
  }

  // 🔹 When client wants to stop receiving updates for a SKU
  @SubscribeMessage('unsubscribe_price_updates')
  handleUnsubscribe(
    @MessageBody() data: { sku: string },
    @ConnectedSocket() client: Socket,
  ) {
    const { sku } = data;
    if (!sku) return;

    const current = this.clients.get(sku) || [];
    const filtered = current.filter((id) => id !== client.id);
    if (filtered.length === 0) this.clients.delete(sku);
    else this.clients.set(sku, filtered);

    console.log(`Client ${client.id} unsubscribed from SKU: ${sku}`);
  }

  // 🔹 Called internally when you want to broadcast a price update
  broadcastPriceUpdate(sku: string, payload: any) {
    const subscribers = this.clients.get(sku) || [];
    subscribers.forEach((socketId) => {
      this.server.to(socketId).emit('tradeUpdate', payload);
    });
  }

  broadcastPriceUpdate2(sku: string, payload: any) {
    if (sku) {
      // dynamic event name — merchant listens to `payment:status:{intentId}`
      const eventName = `price:update:${sku}`;
      this.server.emit(eventName, payload);
      console.log(`Emitted ${eventName} to all clients`);
    } else {
      // fallback broadcast event for legacy / unspecified intent flows
      this.server.emit('payment:status', payload);
      this.logger.log(`Emitted payment:status (broadcast) — intentId missing`);
    }
  }
}

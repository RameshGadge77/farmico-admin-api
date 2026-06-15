import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Server, Socket } from 'socket.io';
import { Trade } from './trade.schema';
import { Order } from './order.schema';

@WebSocketGateway({
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
    credentials: true,
  },
  namespace: '/price',
})
export class PriceGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  // Track connected clients (optional)
  private clients: Map<string, string[]> = new Map();

  constructor(
    @InjectModel(Trade.name) private readonly tradeModel: Model<Trade>,
    @InjectModel(Order.name) private readonly orderModel: Model<Order>,
  ) { }

  // Called when a new client connects
  handleConnection(client: Socket) {
    console.log({ client: "client connecting to price gateway" });
    void client;
  }

  // Called when a client disconnects
  handleDisconnect(client: Socket) {
    void client;
  }

  /**
   * Client sends this event to subscribe to a SKU
   * Example payload: { sku: "SPI-BO-001" }
   */
  @SubscribeMessage('subscribe_price_updates')
  handleSubscribe(
    @MessageBody() data: { sku: string },
    @ConnectedSocket() client: Socket,
  ) {
    const { sku } = data;
    if (!sku) return;

    console.log(`Client ${client.id} subscribed to SKU: ${sku}`);
    client.join(sku);
  }

  /**
   * Request/response socket event.
   * Input: { skuId: string }
   * Output: latest LTP if a trade exists, otherwise lowest active sell listing price,
   * and the corresponding available quantity + listing id from that lowest listing.
   */
  @SubscribeMessage('get_sku_price_snapshot')
  async getSkuPriceSnapshot(
    @MessageBody() data: { skuId?: string; sku?: string },
    @ConnectedSocket() client: Socket,
  ) {
    try {
      const skuId = (data?.skuId || data?.sku || '').trim();
      if (!skuId) {
        throw new BadRequestException('skuId is required');
      }

      const [recentTrades, lowestSellOrder] = await Promise.all([
        this.tradeModel
          .find({
            $or: [{ symbol: skuId }, { skuId }],
          })
          .sort({ createdAt: -1 })
          .select('price quantity createdAt symbol skuId')
          .limit(2)
          .lean(),
        this.orderModel
          .findOne({
            $or: [{ symbol: skuId }, { skuId }],
            side: 'SELL',
            status: { $in: ['OPEN', 'PARTIALLY_FILLED'] },
            price: { $gt: 0 },
          })
          .sort({ price: 1, createdAt: 1 })
          .select(
            'price quantity filledQuantity remainingQuantity productListingId',
          )
          .lean(),
      ]);
      const lastTrade = recentTrades[0];
      const previousTrade = recentTrades[1];

      const availableQuantity = lowestSellOrder
        ? Number(
          lowestSellOrder.remainingQuantity ??
          lowestSellOrder.quantity - (lowestSellOrder.filledQuantity || 0),
        )
        : 0;

      const listingId = lowestSellOrder?.productListingId
        ? lowestSellOrder.productListingId.toString()
        : null;

      const marketPrice = lastTrade?.price ?? lowestSellOrder?.price ?? null;
      const priceSource = lastTrade
        ? 'TRADE'
        : lowestSellOrder
          ? 'LOWEST_LISTING'
          : null;
      const priceChange =
        lastTrade && previousTrade
          ? Number((lastTrade.price - previousTrade.price).toFixed(2))
          : 0;
      const priceDirection =
        priceChange > 0 ? 'up' : priceChange < 0 ? 'down' : 'stable';

      const payload = {
        skuId,
        marketPrice,
        ltp: marketPrice,
        priceSource,
        priceChange,
        priceDirection,
        availableQuantity,
        listingId,
        hasTrades: !!lastTrade,
        lastTradeAt: (lastTrade as any)?.createdAt ?? null,
      };

      console.log('sku_price_snapshot', payload);
      client.emit('sku_price_snapshot', payload);
      return payload;
    } catch (error) {
      const message =
        error instanceof BadRequestException
          ? error.message
          : `Failed to get SKU price snapshot: ${error.message}`;

      client.emit('sku_price_snapshot_error', { message });
      return { error: message };
    }
  }

  /**
   * Broadcast price updates to all clients subscribed to a SKU.
   */
  broadcastPriceUpdate(sku: string, priceData: any) {
    console.log(`Broadcasting update for ${sku}:`, priceData);
    const eventName = `price:update:${sku}`;
    this.server.emit(eventName, priceData);
    console.log(`Emitted ${eventName} to all clients`);
  }
}

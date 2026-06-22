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
import { Server, Socket } from 'socket.io';
import { SkuCmpService } from './sku-cmp.service';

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

  constructor(private readonly skuCmpService: SkuCmpService) {}

  handleConnection(client: Socket) {
    console.log({ client: 'client connecting to price gateway' });
    void client;
  }

  handleDisconnect(client: Socket) {
    void client;
  }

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
   * CMP snapshot: best ask from live orderbook (lowest open sell).
   * LTP is returned separately and must not be used as CMP.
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

      const payload = await this.skuCmpService.buildSnapshot(skuId);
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

  async publishCmpUpdate(skuId: string) {
    const snapshot = await this.skuCmpService.buildSnapshot(skuId);
    if (!this.server) return snapshot;

    const eventName = `price:update:${skuId}`;
    this.server.emit(eventName, snapshot);
    console.log(`Emitted ${eventName}`, snapshot);
    return snapshot;
  }

  broadcastPriceUpdate(sku: string, priceData: Record<string, unknown>) {
    console.log(`Broadcasting update for ${sku}:`, priceData);
    const eventName = `price:update:${sku}`;
    this.server.emit(eventName, priceData);
    console.log(`Emitted ${eventName} to all clients`);
  }
}

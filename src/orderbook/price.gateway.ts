import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: {
    origin: '*', // Allow all for now — restrict in production
    methods: ['GET', 'POST'],
    credentials: true,
  },
  namespace: '/price',
})
export class PriceGateway {
  @WebSocketServer()
  server: Server;

  // Track connected clients (optional)
  private clients: Map<string, string[]> = new Map();

  // Called when a new client connects
  handleConnection(client: Socket) {
    // console.log(`✅ Client connected: ${client.id}`);
  }

  // Called when a client disconnects
  handleDisconnect(client: Socket) {
    // console.log(`⚠️ Client disconnected: ${client.id}`);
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

    console.log(`📩 Client ${client.id} subscribed to SKU: ${sku}`);
    client.join(sku);
  }

  /**
   * Broadcast price updates to all clients subscribed to a SKU
   */
  broadcastPriceUpdate(sku: string, priceData: any) {
    console.log(`📤 Broadcasting update for ${sku}:`, priceData);
    // this.server.to(sku).emit(`price:update:${sku}`, priceData);
    const eventName = `price:update:${sku}`;
    this.server.emit(eventName, priceData);
    console.log(`Emitted ${eventName} to all clients`);
  }
}

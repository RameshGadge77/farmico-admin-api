import { redis } from './orderbook.redis';

// In-memory fallback when Redis is not available
class InMemoryOrderBook {
  private orderBooks: Map<string, any[]> = new Map();

  async zadd(key: string, score: number, member: string) {
    if (!this.orderBooks.has(key)) {
      this.orderBooks.set(key, []);
    }
    const orders = this.orderBooks.get(key)!;
    orders.push({ score, member });
    orders.sort((a, b) => a.score - b.score);
  }

  async zrange(key: string, start: number, stop: number) {
    const orders = this.orderBooks.get(key) || [];
    // Handle negative indices like Redis
    const length = orders.length;
    const actualStart = start < 0 ? Math.max(0, length + start) : start;
    const actualStop = stop < 0 ? length + stop : stop;
    return orders.slice(actualStart, actualStop + 1).map((o) => o.member);
  }

  async zrem(key: string, member: string) {
    const orders = this.orderBooks.get(key) || [];
    const index = orders.findIndex((o) => o.member === member);
    if (index !== -1) {
      orders.splice(index, 1);
    }
  }
}

const fallbackOrderBook = new InMemoryOrderBook();
const fallbackLtp = new Map<string, number>();

// Helper function to use Redis or fallback
async function safeRedisOperation(
  operation: () => Promise<any>,
  fallbackOperation: () => Promise<any>,
) {
  try {
    return await operation();
  } catch (error) {
    console.warn(
      'Redis operation failed, using in-memory fallback:',
      error.message,
    );
    return await fallbackOperation();
  }
}

export class OrderBookManager {
  private static normalizeId(id: any) {
    return id?.toString?.() ?? String(id);
  }

  static getBuyKey(symbol: string) {
    return `orderbook:${symbol}:buy`;
  }
  static getSellKey(symbol: string) {
    return `orderbook:${symbol}:sell`;
  }

  static async addOrder(order: any) {
    await this.removeOrderById(order.symbol, order.side, order._id);

    const key =
      order.side === 'BUY'
        ? this.getBuyKey(order.symbol)
        : this.getSellKey(order.symbol);
    // For BUY orders: higher price = higher priority (descending)
    // For SELL orders: lower price = higher priority (ascending)
    // Add timestamp for time priority (earlier = higher priority)
    const timestamp = Date.now();
    const score =
      order.side === 'BUY'
        ? -order.price * 1e10 + timestamp // Negative price for descending order
        : order.price * 1e10 + timestamp; // Positive price for ascending order

    return safeRedisOperation(
      () => redis.zadd(key, score, JSON.stringify(order)),
      () => fallbackOrderBook.zadd(key, score, JSON.stringify(order)),
    );
  }

  static getLtpKey(symbol: string) {
    return `ltp:${symbol}`;
  }

  static async setLastTradedPrice(symbol: string, price: number) {
    const key = this.getLtpKey(symbol);
    return safeRedisOperation(
      () => redis.set(key, price.toString()),
      async () => {
        fallbackLtp.set(key, price);
        return 'OK';
      },
    );
  }

  static async getLastTradedPrice(symbol: string): Promise<number | null> {
    const key = this.getLtpKey(symbol);
    const result = await safeRedisOperation(
      () => redis.get(key),
      async () => (fallbackLtp.has(key) ? fallbackLtp.get(key) : null),
    );

    if (result === null || result === undefined) return null;
    const value = typeof result === 'string' ? parseFloat(result) : result;
    return Number.isFinite(value) ? value : null;
  }

  static async getTopOrder(symbol: string, side: 'BUY' | 'SELL') {
    const key =
      side === 'BUY' ? this.getBuyKey(symbol) : this.getSellKey(symbol);

    const result = await safeRedisOperation(
      () => redis.zrange(key, 0, 0),
      () => fallbackOrderBook.zrange(key, 0, 0),
    );

    return result.length ? JSON.parse(result[0]) : null;
  }

  static async removeOrder(order: any): Promise<any> {
    return this.removeOrderById(order.symbol, order.side, order._id, true);
  }

  static async removeOrderById(
    symbol: string,
    side: 'BUY' | 'SELL',
    orderId: any,
    warnIfMissing = false,
  ): Promise<any> {
    const key =
      side === 'BUY' ? this.getBuyKey(symbol) : this.getSellKey(symbol);

    // Get all orders and find the one with matching ID
    const targetId = this.normalizeId(orderId);
    const allOrders = await this.getAllOrders(symbol, side);
    const ordersToRemove = allOrders.filter(
      (o) => this.normalizeId(o?._id) === targetId,
    );

    if (ordersToRemove.length === 0) {
      if (warnIfMissing) {
        console.warn(`Order ${targetId} not found in Redis for removal`);
      }
      return 0;
    }

    let removedCount = 0;
    for (const orderToRemove of ordersToRemove) {
      const removed = await safeRedisOperation(
        () => redis.zrem(key, JSON.stringify(orderToRemove)),
        () => fallbackOrderBook.zrem(key, JSON.stringify(orderToRemove)),
      );
      removedCount += Number(removed) || 0;
    }
    return removedCount;
  }

  static async getAllOrders(symbol: string, side: 'BUY' | 'SELL') {
    const key =
      side === 'BUY' ? this.getBuyKey(symbol) : this.getSellKey(symbol);

    const result = await safeRedisOperation(
      () => redis.zrange(key, 0, -1),
      () => fallbackOrderBook.zrange(key, 0, -1),
    );

    return result.map((order: string) => JSON.parse(order));
  }

  static getRedisClient() {
    return redis;
  }
}

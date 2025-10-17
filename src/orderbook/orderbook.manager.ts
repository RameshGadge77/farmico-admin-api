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
  static getBuyKey(symbol: string, location?: string) {
    return location
      ? `orderbook:${symbol}:buy:${location}`
      : `orderbook:${symbol}:buy`;
  }

  static getSellKey(symbol: string, location?: string) {
    return location
      ? `orderbook:${symbol}:sell:${location}`
      : `orderbook:${symbol}:sell`;
  }

  static getLocationsBuyKey(symbol: string) {
    return `orderbook:${symbol}:buy:locations`;
  }

  static getLocationsSellKey(symbol: string) {
    return `orderbook:${symbol}:sell:locations`;
  }

  static async addOrder(order: any) {
    const key =
      order.side === 'BUY'
        ? this.getBuyKey(order.symbol, order.location)
        : this.getSellKey(order.symbol, order.location);

    // For BUY orders: higher price = higher priority (descending)
    // For SELL orders: lower price = higher priority (ascending)
    // Add timestamp for time priority (earlier = higher priority)
    const timestamp = Date.now();
    const score =
      order.side === 'BUY'
        ? -order.price * 1e10 + timestamp // Negative price for descending order
        : order.price * 1e10 + timestamp; // Positive price for ascending order

    // Track locations for this symbol and side
    if (order.location) {
      const locationsKey =
        order.side === 'BUY'
          ? this.getLocationsBuyKey(order.symbol)
          : this.getLocationsSellKey(order.symbol);

      await safeRedisOperation(
        () => redis.sadd(locationsKey, order.location),
        () => Promise.resolve(), // Skip location tracking in fallback for simplicity
      );
    }

    return safeRedisOperation(
      () => redis.zadd(key, score, JSON.stringify(order)),
      () => fallbackOrderBook.zadd(key, score, JSON.stringify(order)),
    );
  }

  static async getTopOrder(
    symbol: string,
    side: 'BUY' | 'SELL',
    location?: string,
  ) {
    const key =
      side === 'BUY'
        ? this.getBuyKey(symbol, location)
        : this.getSellKey(symbol, location);

    const result = await safeRedisOperation(
      () => redis.zrange(key, 0, 0),
      () => fallbackOrderBook.zrange(key, 0, 0),
    );

    return result.length ? JSON.parse(result[0]) : null;
  }

  static async removeOrder(order: any) {
    const key =
      order.side === 'BUY'
        ? this.getBuyKey(order.symbol, order.location)
        : this.getSellKey(order.symbol, order.location);

    // Get all orders and find the one with matching ID
    const allOrders = await this.getAllOrders(order.symbol, order.side);
    const orderToRemove = allOrders.find((o) => o._id === order._id);

    if (orderToRemove) {
      return safeRedisOperation(
        () => redis.zrem(key, JSON.stringify(orderToRemove)),
        () => fallbackOrderBook.zrem(key, JSON.stringify(orderToRemove)),
      );
    } else {
      console.warn(`Order ${order._id} not found in Redis for removal`);
      return Promise.resolve(0);
    }
  }

  static async getAllOrders(
    symbol: string,
    side: 'BUY' | 'SELL',
    location?: string,
  ) {
    if (location) {
      // Get orders from specific location
      const key =
        side === 'BUY'
          ? this.getBuyKey(symbol, location)
          : this.getSellKey(symbol, location);

      const result = await safeRedisOperation(
        () => redis.zrange(key, 0, -1),
        () => fallbackOrderBook.zrange(key, 0, -1),
      );

      return result.map((order: string) => JSON.parse(order));
    } else {
      // Get orders from ALL locations (including base key for location-less orders)
      const allOrders: any[] = [];

      // First, get orders from the base key (location-less orders)
      const baseKey =
        side === 'BUY' ? this.getBuyKey(symbol) : this.getSellKey(symbol);

      const baseResult = await safeRedisOperation(
        () => redis.zrange(baseKey, 0, -1),
        () => fallbackOrderBook.zrange(baseKey, 0, -1),
      );

      allOrders.push(...baseResult.map((order: string) => JSON.parse(order)));

      // Then, get orders from all specific locations
      const locations = await this.getAvailableLocations(symbol, side);

      for (const loc of locations) {
        const locationKey =
          side === 'BUY'
            ? this.getBuyKey(symbol, loc)
            : this.getSellKey(symbol, loc);

        const locationResult = await safeRedisOperation(
          () => redis.zrange(locationKey, 0, -1),
          () => fallbackOrderBook.zrange(locationKey, 0, -1),
        );

        allOrders.push(
          ...locationResult.map((order: string) => JSON.parse(order)),
        );
      }

      // Sort combined orders by price priority
      allOrders.sort((a, b) => {
        if (side === 'BUY') {
          return b.price - a.price; // Higher price first for buy orders
        } else {
          return a.price - b.price; // Lower price first for sell orders
        }
      });

      return allOrders;
    }
  }

  /**
   * Get all available locations for a symbol and side
   */
  static async getAvailableLocations(
    symbol: string,
    side: 'BUY' | 'SELL',
  ): Promise<string[]> {
    const locationsKey =
      side === 'BUY'
        ? this.getLocationsBuyKey(symbol)
        : this.getLocationsSellKey(symbol);

    return safeRedisOperation(
      () => redis.smembers(locationsKey),
      () => Promise.resolve([]), // Return empty array in fallback
    );
  }

  /**
   * Get best orders across all locations, sorted by location preference and price
   */
  static async getBestOrdersByLocation(
    symbol: string,
    side: 'BUY' | 'SELL',
    preferredLocation?: string,
  ): Promise<Array<{ location: string; order: any }>> {
    const locations = await this.getAvailableLocations(symbol, side);
    const ordersWithLocation: Array<{ location: string; order: any }> = [];

    // Get top order from each location
    for (const location of locations) {
      const topOrder = await this.getTopOrder(symbol, side, location);
      if (topOrder) {
        ordersWithLocation.push({ location, order: topOrder });
      }
    }

    // Sort by location preference, then by price
    ordersWithLocation.sort((a, b) => {
      // Preferred location comes first
      if (preferredLocation) {
        if (
          a.location === preferredLocation &&
          b.location !== preferredLocation
        )
          return -1;
        if (
          b.location === preferredLocation &&
          a.location !== preferredLocation
        )
          return 1;
      }

      // Then sort by price (best price first)
      if (side === 'BUY') {
        return b.order.price - a.order.price; // Higher price first for buy orders
      } else {
        return a.order.price - b.order.price; // Lower price first for sell orders
      }
    });

    return ordersWithLocation;
  }

  /**
   * Get the best matching order for a given order, considering location preference
   */
  static async findBestMatch(order: any): Promise<any> {
    const oppositeSide = order.side === 'BUY' ? 'SELL' : 'BUY';

    // First try to find match in the same location
    if (order.location) {
      const sameLocationMatch = await this.getTopOrder(
        order.symbol,
        oppositeSide,
        order.location,
      );
      if (sameLocationMatch && this.canMatch(order, sameLocationMatch)) {
        return sameLocationMatch;
      }
    }

    // If no match in same location, look across all locations
    const ordersWithLocation = await this.getBestOrdersByLocation(
      order.symbol,
      oppositeSide,
      order.location,
    );

    for (const { order: candidateOrder } of ordersWithLocation) {
      if (this.canMatch(order, candidateOrder)) {
        return candidateOrder;
      }
    }

    return null;
  }

  /**
   * Check if two orders can be matched based on price
   */
  private static canMatch(buyOrder: any, sellOrder: any): boolean {
    const buy = buyOrder.side === 'BUY' ? buyOrder : sellOrder;
    const sell = buyOrder.side === 'SELL' ? buyOrder : sellOrder;

    return buy.price >= sell.price;
  }

  static getRedisClient() {
    return redis;
  }
}

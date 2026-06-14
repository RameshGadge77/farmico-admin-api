import { OrderBookManager } from './orderbook.manager';

const sortedSets = new Map<string, Array<{ score: number; member: string }>>();

jest.mock('./orderbook.redis', () => ({
  redis: {
    zadd: jest.fn(async (key: string, score: number, member: string) => {
      const entries = sortedSets.get(key) ?? [];
      entries.push({ score, member });
      entries.sort((a, b) => a.score - b.score);
      sortedSets.set(key, entries);
      return 1;
    }),
    zrange: jest.fn(async (key: string, start: number, stop: number) => {
      const entries = sortedSets.get(key) ?? [];
      const length = entries.length;
      const actualStart = start < 0 ? Math.max(0, length + start) : start;
      const actualStop = stop < 0 ? length + stop : stop;
      return entries
        .slice(actualStart, actualStop + 1)
        .map((entry) => entry.member);
    }),
    zrem: jest.fn(async (key: string, member: string) => {
      const entries = sortedSets.get(key) ?? [];
      const index = entries.findIndex((entry) => entry.member === member);
      if (index === -1) return 0;
      entries.splice(index, 1);
      sortedSets.set(key, entries);
      return 1;
    }),
    get: jest.fn(),
    set: jest.fn(),
  },
}));

describe('OrderBookManager', () => {
  beforeEach(() => {
    sortedSets.clear();
    jest.clearAllMocks();
  });

  it('replaces an existing order when the same id is added with a new price', async () => {
    const orderId = 'order-1';
    const symbol = 'SKU-TEST';

    await OrderBookManager.addOrder({
      _id: orderId,
      symbol,
      side: 'SELL',
      price: 100,
      quantity: 10,
      remainingQuantity: 10,
    });

    await OrderBookManager.addOrder({
      _id: { toString: () => orderId },
      symbol,
      side: 'SELL',
      price: 80,
      quantity: 10,
      remainingQuantity: 10,
    });

    const orders = await OrderBookManager.getAllOrders(symbol, 'SELL');
    const topOrder = await OrderBookManager.getTopOrder(symbol, 'SELL');

    expect(orders).toHaveLength(1);
    expect(orders[0].price).toBe(80);
    expect(topOrder.price).toBe(80);
  });
});

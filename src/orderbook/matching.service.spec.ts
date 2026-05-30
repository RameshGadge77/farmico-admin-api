import { Types } from 'mongoose';
import { MatchingService } from './matching.service';
import { OrderBookManager } from './orderbook.manager';

type BookOrder = {
  _id: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  price: number;
  quantity: number;
  filledQuantity: number;
  remainingQuantity: number;
};

describe('MatchingService.match', () => {
  let service: MatchingService;
  let orderModel: { updateOne: jest.Mock };
  let buyOrders: BookOrder[];
  let sellOrders: BookOrder[];
  let trades: Array<{
    price: number;
    quantity: number;
    buyId: string;
    sellId: string;
  }>;
  let logSpy: jest.SpyInstance;

  const symbol = 'TEST-SKU';

  const order = (
    side: 'BUY' | 'SELL',
    price: number,
    remainingQuantity: number,
  ): BookOrder => ({
    _id: new Types.ObjectId().toString(),
    symbol,
    side,
    price,
    quantity: remainingQuantity,
    filledQuantity: 0,
    remainingQuantity,
  });

  const sortBook = () => {
    buyOrders.sort((a, b) => b.price - a.price);
    sellOrders.sort((a, b) => a.price - b.price);
  };

  beforeEach(() => {
    orderModel = {
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    service = Reflect.construct(MatchingService, [
      orderModel,
      ...Array(17).fill({}),
    ]) as MatchingService;
    buyOrders = [];
    sellOrders = [];
    trades = [];
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);

    jest
      .spyOn(OrderBookManager, 'getTopOrder')
      .mockImplementation(async (_symbol: string, side: 'BUY' | 'SELL') => {
        sortBook();
        return side === 'BUY'
          ? (buyOrders[0] ?? null)
          : (sellOrders[0] ?? null);
      });
    jest
      .spyOn(OrderBookManager, 'removeOrder')
      .mockImplementation(async (item) => {
        const book = item.side === 'BUY' ? buyOrders : sellOrders;
        const index = book.findIndex((existing) => existing._id === item._id);
        if (index >= 0) book.splice(index, 1);
      });
    jest
      .spyOn(OrderBookManager, 'addOrder')
      .mockImplementation(async (item) => {
        const book = item.side === 'BUY' ? buyOrders : sellOrders;
        book.push(item);
        sortBook();
      });

    jest
      .spyOn(service as any, 'executeTrade')
      .mockImplementation(
        async (
          buy: BookOrder,
          sell: BookOrder,
          price: number,
          quantity: number,
        ) => {
          trades.push({ price, quantity, buyId: buy._id, sellId: sell._id });
          return {};
        },
      );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sweeps crossed liquidity across two sell levels', async () => {
    sellOrders = [order('SELL', 12, 10), order('SELL', 15, 100)];
    buyOrders = [order('BUY', 15, 100)];

    await service.match(symbol);

    expect(trades).toMatchObject([
      { price: 12, quantity: 10 },
      { price: 15, quantity: 90 },
    ]);
    expect(buyOrders).toHaveLength(0);
    expect(sellOrders).toHaveLength(1);
    expect(sellOrders[0]).toMatchObject({
      side: 'SELL',
      price: 15,
      remainingQuantity: 10,
      filledQuantity: 90,
    });
  });

  it('sweeps crossed liquidity across multiple sell levels', async () => {
    sellOrders = [
      order('SELL', 12, 10),
      order('SELL', 13, 20),
      order('SELL', 14, 30),
      order('SELL', 15, 100),
    ];
    buyOrders = [order('BUY', 15, 150)];

    await service.match(symbol);

    expect(trades).toMatchObject([
      { price: 12, quantity: 10 },
      { price: 13, quantity: 20 },
      { price: 14, quantity: 30 },
      { price: 15, quantity: 90 },
    ]);
    expect(buyOrders).toHaveLength(0);
    expect(sellOrders).toHaveLength(1);
    expect(sellOrders[0]).toMatchObject({
      side: 'SELL',
      price: 15,
      remainingQuantity: 10,
      filledQuantity: 90,
    });
  });

  it('does not trade when best buy is below best sell', async () => {
    buyOrders = [order('BUY', 15, 100)];
    sellOrders = [order('SELL', 16, 50)];

    await service.match(symbol);

    expect(trades).toHaveLength(0);
    expect(buyOrders[0].remainingQuantity).toBe(100);
    expect(sellOrders[0].remainingQuantity).toBe(50);
  });

  it('skips concurrent matches for the same symbol', async () => {
    sellOrders = [order('SELL', 12, 10)];
    buyOrders = [order('BUY', 12, 10)];

    let releaseTrade: () => void = () => undefined;
    (service as any).executeTrade.mockImplementationOnce(
      async (
        buy: BookOrder,
        sell: BookOrder,
        price: number,
        quantity: number,
      ) => {
        trades.push({ price, quantity, buyId: buy._id, sellId: sell._id });
        await new Promise<void>((resolve) => {
          releaseTrade = resolve;
        });
        return {};
      },
    );

    const firstMatch = service.match(symbol);
    await Promise.resolve();
    await service.match(symbol);
    releaseTrade();
    await firstMatch;

    expect(trades).toHaveLength(1);
    expect(logSpy).toHaveBeenCalledWith(
      `Match already running for ${symbol}, skipping`,
    );
  });
});

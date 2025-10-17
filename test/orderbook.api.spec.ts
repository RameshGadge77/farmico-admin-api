// Test script for orderbook API
import { Test, TestingModule } from '@nestjs/testing';
import { OrderbookController } from '../src/orderbook/orderbook.controller';
import { MatchingService } from '../src/orderbook/matching.service';
import { ProductMarketService } from '../src/orderbook/product-market.service';
import { getModelToken } from '@nestjs/mongoose';
import { Order } from '../src/orderbook/order.schema';
import { Trade } from '../src/orderbook/trade.schema';

describe('OrderbookController - getOrderBook', () => {
  let controller: OrderbookController;
  let mockOrderModel: any;

  beforeEach(async () => {
    // Mock order data with locations
    const mockOrders = [
      {
        symbol: 'RICE-PR-001',
        side: 'BUY',
        price: 52.50,
        quantity: 100,
        remainingQuantity: 100,
        location: 'Mumbai',
        status: 'OPEN',
        createdAt: new Date(),
      },
      {
        symbol: 'RICE-PR-001',
        side: 'BUY',
        price: 52.00,
        quantity: 200,
        remainingQuantity: 150,
        location: 'Delhi',
        status: 'PARTIALLY_FILLED',
        createdAt: new Date(),
      },
      {
        symbol: 'RICE-PR-001',
        side: 'SELL',
        price: 53.00,
        quantity: 80,
        remainingQuantity: 80,
        location: 'Mumbai',
        status: 'OPEN',
        createdAt: new Date(),
      },
      {
        symbol: 'RICE-PR-001',
        side: 'SELL',
        price: 53.50,
        quantity: 120,
        remainingQuantity: 120,
        location: 'Delhi',
        status: 'OPEN',
        createdAt: new Date(),
      },
    ];

    mockOrderModel = {
      find: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      exec: jest.fn().mockImplementation(() => {
        const query = mockOrderModel.find.mock.calls[mockOrderModel.find.mock.calls.length - 1][0];
        if (query.side === 'BUY') {
          return Promise.resolve(mockOrders.filter(o => o.side === 'BUY'));
        } else if (query.side === 'SELL') {
          return Promise.resolve(mockOrders.filter(o => o.side === 'SELL'));
        }
        return Promise.resolve(mockOrders);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrderbookController],
      providers: [
        {
          provide: MatchingService,
          useValue: {},
        },
        {
          provide: ProductMarketService,
          useValue: {},
        },
        {
          provide: getModelToken(Order.name),
          useValue: mockOrderModel,
        },
        {
          provide: getModelToken(Trade.name),
          useValue: {},
        },
      ],
    }).compile();

    controller = module.get<OrderbookController>(OrderbookController);
  });

  it('should return location-enhanced orderbook', async () => {
    const result = await controller.getOrderBook('RICE-PR-001', 20, undefined, 'true');

    console.log('🔍 Testing GET /orders/orderbook/RICE-PR-001?includeAllLocations=true');
    console.log(JSON.stringify(result, null, 2));

    expect(result).toBeDefined();
    expect(result.symbol).toBe('RICE-PR-001');
    expect(result.locations).toBeDefined();
    expect(result.globalBest).toBeDefined();
    expect(result.availableLocations).toBeDefined();
    expect(result.locationSummary).toBeDefined();

    // Check locations structure
    expect(result.locations['Mumbai']).toBeDefined();
    expect(result.locations['Delhi']).toBeDefined();
    
    // Check Mumbai location has both bids and asks
    expect(result.locations['Mumbai'].bids).toBeDefined();
    expect(result.locations['Mumbai'].asks).toBeDefined();
    expect(result.locations['Mumbai'].bids.length).toBeGreaterThan(0);
    expect(result.locations['Mumbai'].asks.length).toBeGreaterThan(0);

    // Check Delhi location
    expect(result.locations['Delhi'].bids).toBeDefined();
    expect(result.locations['Delhi'].asks).toBeDefined();

    // Check global best prices
    expect(result.globalBest.bestBid).toBeDefined();
    expect(result.globalBest.bestAsk).toBeDefined();
    expect(result.globalBest.bestBid.price).toBe(52.50); // Highest bid
    expect(result.globalBest.bestAsk.price).toBe(53.00); // Lowest ask
  });

  it('should return single location orderbook', async () => {
    const result = await controller.getOrderBook('RICE-PR-001', 20, 'Mumbai', 'false');

    console.log('🔍 Testing GET /orders/orderbook/RICE-PR-001?location=Mumbai');
    console.log(JSON.stringify(result, null, 2));

    expect(result).toBeDefined();
    expect(result.symbol).toBe('RICE-PR-001');
    expect(result.location).toBe('Mumbai');
    expect(result.bids).toBeDefined();
    expect(result.asks).toBeDefined();
    expect(result.spread).toBeDefined();
  });

  it('should calculate spreads correctly', async () => {
    const result = await controller.getOrderBook('RICE-PR-001', 20, undefined, 'true');

    // Check Mumbai spread (52.50 bid, 53.00 ask = 0.50 spread)
    const mumbaiSpread = result.locations['Mumbai'].spread;
    expect(mumbaiSpread).toBeDefined();
    expect(mumbaiSpread.absolute).toBe(0.50);
    expect(mumbaiSpread.percentage).toBeCloseTo(0.94, 1);

    // Check global spread
    const globalSpread = result.globalBest.globalSpread;
    expect(globalSpread).toBeDefined();
    expect(globalSpread.absolute).toBe(0.50);
    expect(globalSpread.percentage).toBeCloseTo(0.94, 1);
  });

  it('should include location summary', async () => {
    const result = await controller.getOrderBook('RICE-PR-001', 20, undefined, 'true');

    expect(result.locationSummary).toBeDefined();
    expect(result.locationSummary['Mumbai']).toBeDefined();
    expect(result.locationSummary['Delhi']).toBeDefined();

    // Check Mumbai summary
    const mumbaiSummary = result.locationSummary['Mumbai'];
    expect(mumbaiSummary.totalBids).toBe(1);
    expect(mumbaiSummary.totalAsks).toBe(1);
    expect(mumbaiSummary.bidQuantity).toBe(100);
    expect(mumbaiSummary.askQuantity).toBe(80);

    // Check Delhi summary  
    const delhiSummary = result.locationSummary['Delhi'];
    expect(delhiSummary.totalBids).toBe(1);
    expect(delhiSummary.totalAsks).toBe(1);
    expect(delhiSummary.bidQuantity).toBe(150);
    expect(delhiSummary.askQuantity).toBe(120);
  });
});
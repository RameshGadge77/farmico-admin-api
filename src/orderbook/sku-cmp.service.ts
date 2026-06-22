import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Trade } from './trade.schema';
import { OrderBookManager } from './orderbook.manager';

export type SkuCmpSnapshot = {
  skuId: string;
  /** Best price a buyer can trade at now (lowest open sell / best ask). */
  marketPrice: number | null;
  /** Last traded price — informational only, not used as CMP. */
  ltp: number | null;
  priceSource: 'BOOK' | 'TRADE' | null;
  priceChange: number;
  priceDirection: 'up' | 'down' | 'stable';
  availableQuantity: number;
  listingId: string | null;
  hasTrades: boolean;
  lastTradeAt: Date | string | null;
};

const orderAvailableQuantity = (order: {
  quantity?: number;
  filledQuantity?: number;
  remainingQuantity?: number;
}) => {
  const filled = Number(order.filledQuantity || 0);
  const remaining = order.remainingQuantity;
  if (remaining !== undefined && remaining !== null) {
    return Math.max(0, Number(remaining) || 0);
  }
  return Math.max(0, Number(order.quantity || 0) - filled);
};

@Injectable()
export class SkuCmpService {
  constructor(@InjectModel(Trade.name) private readonly tradeModel: Model<Trade>) {}

  async buildSnapshot(skuId: string): Promise<SkuCmpSnapshot> {
    const normalizedSkuId = (skuId || '').trim();
    const [recentTrades, bestSellOrder, sellOrders, redisLtp] = await Promise.all([
      this.tradeModel
        .find({
          $or: [{ symbol: normalizedSkuId }, { skuId: normalizedSkuId }],
        })
        .sort({ createdAt: -1 })
        .select('price quantity createdAt symbol skuId')
        .limit(2)
        .lean(),
      OrderBookManager.getTopOrder(normalizedSkuId, 'SELL'),
      OrderBookManager.getAllOrders(normalizedSkuId, 'SELL'),
      OrderBookManager.getLastTradedPrice(normalizedSkuId),
    ]);

    const lastTrade = recentTrades[0];
    const previousTrade = recentTrades[1];

    const availableQuantity = sellOrders.reduce(
      (sum, order) => sum + orderAvailableQuantity(order),
      0,
    );

    const bestAskAvailable =
      bestSellOrder && orderAvailableQuantity(bestSellOrder) > 0
        ? Number(bestSellOrder.price)
        : null;

    const marketPrice =
      bestAskAvailable !== null && Number.isFinite(bestAskAvailable)
        ? bestAskAvailable
        : null;

    const ltp =
      lastTrade?.price ??
      (redisLtp !== null && Number.isFinite(redisLtp) ? redisLtp : null);

    const priceChange =
      lastTrade && previousTrade
        ? Number((lastTrade.price - previousTrade.price).toFixed(2))
        : 0;
    const priceDirection =
      priceChange > 0 ? 'up' : priceChange < 0 ? 'down' : 'stable';

    const listingId =
      bestSellOrder?.productListingId != null
        ? String(bestSellOrder.productListingId)
        : null;

    return {
      skuId: normalizedSkuId,
      marketPrice,
      ltp,
      priceSource: marketPrice !== null ? 'BOOK' : null,
      priceChange,
      priceDirection,
      availableQuantity,
      listingId,
      hasTrades: !!lastTrade,
      lastTradeAt: (lastTrade as any)?.createdAt ?? null,
    };
  }
}

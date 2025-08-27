import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Order, OrderSchema } from './order.schema';
import { Trade, TradeSchema } from './trade.schema';
import { Market, MarketSchema } from './market.schema';
import { MatchingService } from './matching.service';
import { OrderbookController } from './orderbook.controller';
import { MarketService } from './market.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Order.name, schema: OrderSchema },
      { name: Trade.name, schema: TradeSchema },
      { name: Market.name, schema: MarketSchema },
    ]),
  ],
  providers: [MatchingService, MarketService],
  controllers: [OrderbookController],
  exports: [MatchingService],
})
export class OrderbookModule {}

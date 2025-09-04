import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Order, OrderSchema } from './order.schema';
import { Trade, TradeSchema } from './trade.schema';
import { MatchingService } from './matching.service';
import { OrderbookController } from './orderbook.controller';
import { ProductMarketService } from './product-market.service';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import {
  ProductListing,
  ProductListingSchema,
} from '../products/schemas/product-listing.schema';
import {
  SellerInventory,
  SellerInventorySchema,
} from '../products/schemas/seller-inventory.schema';
import {
  ProductAttribute,
  ProductAttributeSchema,
} from '../product-attributes/schemas/attribute.schema';
import { SellerInventoryService } from '../products/seller-inventory.service';
import { UsersModule } from '../users/users.module';
import { FundsModule } from '../funds/funds.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Order.name, schema: OrderSchema },
      { name: Trade.name, schema: TradeSchema },
      { name: Product.name, schema: ProductSchema },
      { name: ProductListing.name, schema: ProductListingSchema },
      { name: SellerInventory.name, schema: SellerInventorySchema },
      { name: ProductAttribute.name, schema: ProductAttributeSchema },
    ]),
    UsersModule, // Import UsersModule to access user-related services
    FundsModule, // Import FundsModule to access FundsService
  ],
  providers: [MatchingService, ProductMarketService, SellerInventoryService],
  controllers: [OrderbookController],
  exports: [MatchingService, ProductMarketService],
})
export class OrderbookModule {}

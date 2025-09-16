import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Order, OrderSchema } from './order.schema';
import { Trade, TradeSchema } from './trade.schema';
import { MatchingService } from './matching.service';
import { OrderbookController } from './orderbook.controller';
import { OrderbookGateway } from './orderbook.gateway';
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
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        secret: configService.get<string>('JWT_SECRET'),
        signOptions: { expiresIn: '1h' },
      }),
      inject: [ConfigService],
    }),
    UsersModule, // Import UsersModule to access user-related services
    FundsModule, // Import FundsModule to access FundsService
  ],
  providers: [
    MatchingService,
    ProductMarketService,
    SellerInventoryService,
    OrderbookGateway,
  ],
  controllers: [OrderbookController],
  exports: [MatchingService, ProductMarketService, OrderbookGateway],
})
export class OrderbookModule {}

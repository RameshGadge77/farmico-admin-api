import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Order, OrderSchema } from './order.schema';
import { Trade, TradeSchema } from './trade.schema';
import { MatchingService } from './matching.service';
import { OrderbookController } from './orderbook.controller';
import { MarketplaceController } from './marketplace.controller';
import { OrderbookGateway } from './orderbook.gateway';
import { ProductMarketService } from './product-market.service';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import {
  ProductListing,
  ProductListingSchema,
} from '../products/schemas/product-listing.schema';
import {
  ProductAttribute,
  ProductAttributeSchema,
} from '../product-attributes/schemas/attribute.schema';
import { UsersModule } from '../users/users.module';
import { User, UserSchema } from '../users/user.schema';
import { Admin, AdminSchema } from '../auth/admin.schema';
import { FundsModule } from '../funds/funds.module';
import { AtomicOrderModule } from '../atomic-orders/atomic-order.module';
import { OrderStatusModule } from '../order-status/order-status.module';
import { ProductsModule } from '../products/products.module';
import { StorageModule } from '../storage/storage.module';
import { PriceGateway } from './price.gateway';
import { DispatchModule } from '../dispatch/dispatch.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { ActiveSku, ActiveSkuSchema } from '../products/schemas/active-sku.schema';
import { SKU, SKUSchema } from '../products/schemas/sku.schema';
import { UserAddressesModule } from '../user-addresses/user-addresses.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { Watchlist, WatchlistSchema } from '../schemas/watchlist.schema';
import { BrokerModule } from '../broker/broker.module';
import { DealRoomModule } from '../deal-room/deal-room.module';
import {
  DealRoom,
  DealRoomSchema,
} from '../deal-room/schemas/deal-room.schema';
import { OrderBrokerService } from './order-broker.service';
import { SkuCmpService } from './sku-cmp.service';
import {
  DealActivityEvent,
  DealActivityEventSchema,
} from './schemas/deal-activity-event.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Order.name, schema: OrderSchema },
      { name: Trade.name, schema: TradeSchema },
      { name: DealActivityEvent.name, schema: DealActivityEventSchema },
      { name: Product.name, schema: ProductSchema },
      { name: ProductListing.name, schema: ProductListingSchema },
      { name: ProductAttribute.name, schema: ProductAttributeSchema },
      { name: User.name, schema: UserSchema },
      { name: Admin.name, schema: AdminSchema },
      { name: ActiveSku.name, schema: ActiveSkuSchema },
      { name: SKU.name, schema: SKUSchema },
      { name: Watchlist.name, schema: WatchlistSchema },
      { name: DealRoom.name, schema: DealRoomSchema },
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
    AtomicOrderModule, // Import AtomicOrderModule to access AtomicOrderService
    OrderStatusModule, // Import OrderStatusModule to access OrderStatusService
    StorageModule, // Import StorageModule to access StorageUnitService
    forwardRef(() => ProductsModule), // SellerInventoryService + ProductListingsService
    UserAddressesModule, // Import UserAddressesModule to access UserAddressesService
    DispatchModule, // Import DispatchModule to access DispatchService
    TransactionsModule, // Import TransactionsModule to log order transactions
    NotificationsModule,
    BrokerModule,
    DealRoomModule,
  ],
  providers: [
    MatchingService,
    ProductMarketService,
    OrderbookGateway,
    PriceGateway,
    OrderBrokerService,
    SkuCmpService,
  ],
  controllers: [OrderbookController, MarketplaceController],
  exports: [
    MatchingService,
    ProductMarketService,
    OrderbookGateway,
    PriceGateway,
    OrderBrokerService,
    SkuCmpService,
  ],
})
export class OrderbookModule {}

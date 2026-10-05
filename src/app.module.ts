import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { APP_PIPE } from '@nestjs/core';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ProductsModule } from './products/products.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { LicensesModule } from './licenses/licenses.module';
import { ProductAttributesModule } from './product-attributes/product-attributes.module';
import { OrderbookModule } from './orderbook/orderbook.module';
import { FundsModule } from './funds/funds.module';
import { StorageModule } from './storage/storage.module';
import { DispatchModule } from './dispatch/dispatch.module';
import { OrderStatusModule } from './order-status/order-status.module';
import { AtomicOrderModule } from './atomic-orders/atomic-order.module';
import { JwtUserStrategy } from './auth/jwt-user.strategy';
import { PassportModule } from '@nestjs/passport';
import { WatchlistModule } from './watchlist/watchlist.module';
import { VerificationModule } from './verification/verification.module';
import { ReceiptsModule } from './receipts/receipts.module';
import { TransactionsModule } from './transactions/transactions.module';
import { UserAddressesModule } from './user-addresses/user-addresses.module';
import { NotificationsModule } from './notifications/notifications.module';
import { SupportModule } from './support/support.module';
import { BenchmarkSuiteModule } from './benchmark-suite/benchmark-suite.module';
import { BrokerModule } from './broker/broker.module';
import { DealRoomModule } from './deal-room/deal-room.module';
import { LoadTestingModule } from './load-testing/load-testing.module';
import { AppConfigModule } from './app-config/app-config.module';
import { ShareLinksModule } from './share-links/share-links.module';
import { MetaModule } from './integrations/meta/meta.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    MongooseModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        uri: configService.get<string>('MONGODB_URI'),
      }),
      inject: [ConfigService],
    }),
    AuthModule,
    UsersModule,
    ProductsModule,
    DashboardModule,
    LicensesModule,
    ProductAttributesModule,
    OrderbookModule,
    FundsModule,
    StorageModule,
    DispatchModule,
    OrderStatusModule,
    AtomicOrderModule,
    PassportModule,
    WatchlistModule,
    VerificationModule,
    ReceiptsModule,
    TransactionsModule,
    UserAddressesModule,
    NotificationsModule,
    SupportModule,
    BenchmarkSuiteModule,
    BrokerModule,
    DealRoomModule,
    LoadTestingModule,
    AppConfigModule,
    ShareLinksModule,
    MetaModule,
  ],
  controllers: [AppController],
  providers: [
    JwtUserStrategy,
    AppService,
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        transformOptions: {
          enableImplicitConversion: true,
        },
      }),
    },
  ],
})
export class AppModule {}

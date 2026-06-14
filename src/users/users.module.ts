import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { User, UserSchema } from './user.schema';
import { License, LicenseSchema } from '../licenses/license.schema';
import { S3Service } from '../s3/s3.service';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Aadhaar, AadhaarSchema } from 'src/schemas/aadhar.schema';
import { Pan, PanSchema } from 'src/schemas/pan.schema';
import { Gst, GstSchema } from 'src/schemas/gst.schema';
import { Trade, TradeSchema } from '../orderbook/trade.schema';
import { Order, OrderSchema } from '../orderbook/order.schema';
import { UserAddressesModule } from '../user-addresses/user-addresses.module';
import { BrokerModule } from '../broker/broker.module';
import {
  ProductListing,
  ProductListingSchema,
} from '../products/schemas/product-listing.schema';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: License.name, schema: LicenseSchema },
      { name: Aadhaar.name, schema: AadhaarSchema },
      { name: Pan.name, schema: PanSchema },
      { name: Gst.name, schema: GstSchema },
      { name: Trade.name, schema: TradeSchema },
      { name: Order.name, schema: OrderSchema },
      { name: ProductListing.name, schema: ProductListingSchema },
    ]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        secret: configService.get<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: '1h',
        },
      }),
      inject: [ConfigService],
    }),
    UserAddressesModule,
    BrokerModule,
    NotificationsModule,
  ],
  controllers: [UsersController],
  providers: [UsersService, S3Service],
  exports: [UsersService],
})
export class UsersModule {}

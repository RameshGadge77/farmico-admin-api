import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { License, LicenseSchema } from '../licenses/license.schema';
import { Order, OrderSchema } from '../orderbook/order.schema';
import { Trade, TradeSchema } from '../orderbook/trade.schema';
import {
  BrokerProfile,
  BrokerProfileSchema,
} from '../broker/broker-profile.schema';
import { User, UserSchema } from '../users/user.schema';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { NotificationsModule } from '../notifications/notifications.module';
import { DealRoomAdminController } from './deal-room-admin.controller';
import { DealRoomController } from './deal-room.controller';
import { DealRoomService } from './deal-room.service';
import { DealRoom, DealRoomSchema } from './schemas/deal-room.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DealRoom.name, schema: DealRoomSchema },
      { name: Trade.name, schema: TradeSchema },
      { name: Order.name, schema: OrderSchema },
      { name: License.name, schema: LicenseSchema },
      { name: BrokerProfile.name, schema: BrokerProfileSchema },
      { name: User.name, schema: UserSchema },
      { name: Product.name, schema: ProductSchema },
    ]),
    NotificationsModule,
  ],
  controllers: [DealRoomController, DealRoomAdminController],
  providers: [DealRoomService],
  exports: [DealRoomService],
})
export class DealRoomModule {}

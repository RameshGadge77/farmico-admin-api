import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { License, LicenseSchema } from '../licenses/license.schema';
import { User, UserSchema } from '../users/user.schema';
import { BrokerProfile, BrokerProfileSchema } from './broker-profile.schema';
import { BrokerRating, BrokerRatingSchema } from './broker-rating.schema';
import { DealRoomModule } from '../deal-room/deal-room.module';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import {
  ProductListing,
  ProductListingSchema,
} from '../products/schemas/product-listing.schema';
import {
  ProductAttribute,
  ProductAttributeSchema,
} from '../product-attributes/schemas/attribute.schema';
import { BrokerService } from './broker.service';
import { BrokerController } from './broker.controller';
import { BrokerOperationsController } from './broker-operations.controller';
import { BrokerOperationsService } from './broker-operations.service';
import {
  DealRoom,
  DealRoomSchema,
} from '../deal-room/schemas/deal-room.schema';
import { Order, OrderSchema } from '../orderbook/order.schema';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: License.name, schema: LicenseSchema },
      { name: User.name, schema: UserSchema },
      { name: BrokerProfile.name, schema: BrokerProfileSchema },
      { name: BrokerRating.name, schema: BrokerRatingSchema },
      { name: DealRoom.name, schema: DealRoomSchema },
      { name: Order.name, schema: OrderSchema },
      { name: Product.name, schema: ProductSchema },
      { name: ProductListing.name, schema: ProductListingSchema },
      { name: ProductAttribute.name, schema: ProductAttributeSchema },
    ]),
    DealRoomModule,
    NotificationsModule,
  ],
  controllers: [BrokerController, BrokerOperationsController],
  providers: [BrokerService, BrokerOperationsService],
  exports: [BrokerService, BrokerOperationsService],
})
export class BrokerModule {}

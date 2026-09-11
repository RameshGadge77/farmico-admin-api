import { Module, forwardRef } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ProductsService } from './products.service';
import { ProductsController } from './products.controller';
import { ProductListingsService } from './product-listings.service';
import { ProductListingsController } from './product-listings.controller';
import { SellerInventoryService } from './seller-inventory.service';
import { CommodityService } from './commodity.service';
import { CommodityController } from './commodity.controller';
import { Product, ProductSchema } from './schemas/product.schema';
import { Commodity, CommoditySchema } from './schemas/commodity.schema';
import {
  ProductListing,
  ProductListingSchema,
} from './schemas/product-listing.schema';
import {
  SellerInventory,
  SellerInventorySchema,
} from './schemas/seller-inventory.schema';
import { SKU, SKUSchema } from './schemas/sku.schema';
import { ActiveSku, ActiveSkuSchema } from './schemas/active-sku.schema';
import { Admin, AdminSchema } from '../auth/admin.schema';
import { User, UserSchema } from '../users/user.schema';
import { Receipt, ReceiptSchema } from '../receipts/schemas/receipt.schema';
import { S3Module } from '../s3/s3.module';
import { LicensesModule } from '../licenses/licenses.module';
import {
  ProductAttribute,
  ProductAttributeSchema,
} from '../product-attributes/schemas/attribute.schema';
import { ProductAttributesModule } from '../product-attributes/product-attributes.module';
import {
  StorageUnit,
  StorageUnitSchema,
} from '../storage/schemas/storage-unit.schema';
import { Trade, TradeSchema } from '../orderbook/trade.schema';
import { TransactionsModule } from '../transactions/transactions.module';
import { Order, OrderSchema } from '../orderbook/order.schema';
import { NotificationsModule } from '../notifications/notifications.module';
import { License, LicenseSchema } from '../licenses/license.schema';
import {
  DealActivityEvent,
  DealActivityEventSchema,
} from '../orderbook/schemas/deal-activity-event.schema';
import { OrderbookModule } from '../orderbook/orderbook.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: Commodity.name, schema: CommoditySchema },
      { name: ProductListing.name, schema: ProductListingSchema },
      { name: SellerInventory.name, schema: SellerInventorySchema },
      { name: SKU.name, schema: SKUSchema },
      { name: ActiveSku.name, schema: ActiveSkuSchema },
      { name: Admin.name, schema: AdminSchema },
      { name: User.name, schema: UserSchema },
      { name: Receipt.name, schema: ReceiptSchema },
      { name: ProductAttribute.name, schema: ProductAttributeSchema },
      { name: StorageUnit.name, schema: StorageUnitSchema },
      { name: Trade.name, schema: TradeSchema },
      { name: Order.name, schema: OrderSchema },
      { name: License.name, schema: LicenseSchema },
      { name: DealActivityEvent.name, schema: DealActivityEventSchema },
    ]),
    S3Module,
    LicensesModule,
    ProductAttributesModule,
    TransactionsModule,
    NotificationsModule,
    forwardRef(() => OrderbookModule),
  ],
  controllers: [
    ProductsController,
    CommodityController,
    ProductListingsController,
  ],
  providers: [
    ProductsService,
    CommodityService,
    ProductListingsService,
    SellerInventoryService,
  ],
  exports: [
    ProductsService,
    CommodityService,
    ProductListingsService,
    SellerInventoryService,
  ],
})
export class ProductsModule {}

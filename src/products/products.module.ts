import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ProductsService } from './products.service';
import { ProductsController } from './products.controller';
import { ProductListingsService } from './product-listings.service';
import { ProductListingsController } from './product-listings.controller';
import { SellerInventoryService } from './seller-inventory.service';
import { Product, ProductSchema } from './schemas/product.schema';
import {
  ProductListing,
  ProductListingSchema,
} from './schemas/product-listing.schema';
import {
  SellerInventory,
  SellerInventorySchema,
} from './schemas/seller-inventory.schema';
import { Admin, AdminSchema } from '../auth/admin.schema';
import { User, UserSchema } from '../users/user.schema';
import { S3Module } from '../s3/s3.module';
import { LicensesModule } from '../licenses/licenses.module';
import {
  ProductAttribute,
  ProductAttributeSchema,
} from '../product-attributes/schemas/attribute.schema';
import { ProductAttributesModule } from '../product-attributes/product-attributes.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: ProductListing.name, schema: ProductListingSchema },
      { name: SellerInventory.name, schema: SellerInventorySchema },
      { name: Admin.name, schema: AdminSchema },
      { name: User.name, schema: UserSchema },
      { name: ProductAttribute.name, schema: ProductAttributeSchema },
    ]),
    S3Module,
    LicensesModule,
    ProductAttributesModule,
  ],
  controllers: [ProductsController, ProductListingsController],
  providers: [ProductsService, ProductListingsService, SellerInventoryService],
  exports: [ProductsService, ProductListingsService, SellerInventoryService],
})
export class ProductsModule {}

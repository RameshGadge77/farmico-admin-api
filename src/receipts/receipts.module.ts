import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ReceiptsController } from './receipts.controller';
import { ReceiptsService } from './receipts.service';
import { Receipt, ReceiptSchema } from './schemas/receipt.schema';
import {
  ProductListing,
  ProductListingSchema,
} from '../products/schemas/product-listing.schema';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { UsersModule } from 'src/users/users.module';

@Module({
  imports: [
    UsersModule,
    MongooseModule.forFeature([
      { name: Receipt.name, schema: ReceiptSchema },
      { name: ProductListing.name, schema: ProductListingSchema },
      { name: Product.name, schema: ProductSchema },
    ]),
  ],
  controllers: [ReceiptsController],
  providers: [ReceiptsService],
  exports: [ReceiptsService],
})
export class ReceiptsModule {}

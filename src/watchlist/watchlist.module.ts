import { Module } from '@nestjs/common';
import { WatchlistService } from './watchlist.service';
import { WatchlistController } from './watchlist.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Product, ProductSchema } from 'src/products/schemas/product.schema';
import { Watchlist, WatchlistSchema } from 'src/schemas/watchlist.schema';
import {
  ProductAttribute,
  ProductAttributeSchema,
} from 'src/product-attributes/schemas/attribute.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: Watchlist.name, schema: WatchlistSchema },
      { name: ProductAttribute.name, schema: ProductAttributeSchema },
    ]),
  ],
  controllers: [WatchlistController],
  providers: [WatchlistService],
})
export class WatchlistModule {}

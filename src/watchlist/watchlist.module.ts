import { Module } from '@nestjs/common';
import { WatchlistService } from './watchlist.service';
import { WatchlistController } from './watchlist.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Product, ProductSchema } from 'src/products/schemas/product.schema';
import { Commodity, CommoditySchema } from 'src/products/schemas/commodity.schema';
import { Watchlist, WatchlistSchema } from 'src/schemas/watchlist.schema';
import {
  ProductAttribute,
  ProductAttributeSchema,
} from 'src/product-attributes/schemas/attribute.schema';
import { ActiveSku, ActiveSkuSchema } from 'src/products/schemas/active-sku.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: Commodity.name, schema: CommoditySchema },
      { name: Watchlist.name, schema: WatchlistSchema },
      { name: ProductAttribute.name, schema: ProductAttributeSchema },
      { name: ActiveSku.name, schema: ActiveSkuSchema },
    ]),
  ],
  controllers: [WatchlistController],
  providers: [WatchlistService],
})
export class WatchlistModule {}

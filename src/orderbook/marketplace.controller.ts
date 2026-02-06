import { Controller, Get, Query } from '@nestjs/common';
import { ProductMarketService } from './product-market.service';
import { ProductListingFilterDto } from '../products/dto/product-listing.dto';

@Controller('marketplace')
export class MarketplaceController {
  constructor(private readonly productMarketService: ProductMarketService) {}

  @Get()
  async getMarketplace(@Query() filters: ProductListingFilterDto) {
    return this.productMarketService.getMarketplaceOrders(filters);
  }

  @Get('facets')
  async getMarketplaceFacets(@Query() filters: ProductListingFilterDto) {
    return this.productMarketService.getMarketplaceFacets(filters);
  }
}

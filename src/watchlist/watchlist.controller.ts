import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { WatchlistService } from './watchlist.service';
import { JwtAuthGuard, JwtUserAuthGuard } from 'src/auth/jwt-auth.guard';
import { ProductFilterDto } from 'src/products/dto/product.dto';

@Controller('watchlist')
export class WatchlistController {
  constructor(private readonly watchlistService: WatchlistService) {}

  @Get('all')
  @UseGuards(JwtUserAuthGuard)
  getAllWatchlists(@Request() req: any) {
    return this.watchlistService.getAllWatchlists(req.user._id);
  }

  @Get('products')
  @UseGuards(JwtUserAuthGuard)
  getAllProducts(@Request() req: any) {
    return this.watchlistService.getAllProducts(req.user._id);
  }

  @Get('productsV2')
  @UseGuards(JwtUserAuthGuard)
  getAllProductsV2(@Request() req: any, @Query() filters: ProductFilterDto) {
    return this.watchlistService.getAllProductsV2(req.user._id, filters);
  }

  @Post('add')
  @UseGuards(JwtUserAuthGuard)
  addToWatchlist(@Request() req: any, @Body() body: { productId: string }) {
    return this.watchlistService.addToWatchlist(req.user._id, body.productId);
  }

  @Post('remove')
  @UseGuards(JwtUserAuthGuard)
  removeFromWatchlist(
    @Request() req: any,
    @Body() body: { productId: string },
  ) {
    return this.watchlistService.removeFromWatchlist(
      req.user._id,
      body.productId,
    );
  }
}

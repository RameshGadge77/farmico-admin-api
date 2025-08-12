import { Injectable } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import { ProductsService } from '../products/products.service';
import { ProductListingsService } from '../products/product-listings.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly usersService: UsersService,
    private readonly productsService: ProductsService,
    private readonly listingsService: ProductListingsService,
  ) {}

  async getSummary() {
    const [
      userCounts,
      productCounts,
      listingCounts,
      recentUsers,
      recentProducts,
      recentListings,
    ] = await Promise.all([
      this.usersService.getCounts(),
      this.productsService.getCounts(),
      this.listingsService.getCounts(),
      this.usersService.getRecentUsers(5),
      this.productsService.getRecentProducts(5),
      this.listingsService.getRecentListings(5),
    ]);

    return {
      totalUsers: userCounts.total,
      activeUsers: userCounts.active,
      inactiveUsers: userCounts.inactive,
      totalProducts: productCounts.total,
      activeProducts: productCounts.active,
      totalListings: listingCounts.total,
      activeListings: listingCounts.active,
      inStockListings: listingCounts.inStock,
      lowStockListings: listingCounts.lowStock,
      recentUsers,
      recentProducts,
      recentListings,
    };
  }
}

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
    try {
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
    } catch (error) {
      console.error('Error in dashboard summary:', error);
      return {
        totalUsers: 0,
        activeUsers: 0,
        inactiveUsers: 0,
        totalProducts: 0,
        activeProducts: 0,
        totalListings: 0,
        activeListings: 0,
        inStockListings: 0,
        lowStockListings: 0,
        recentUsers: [],
        recentProducts: [],
        recentListings: [],
        error: 'Failed to fetch dashboard summary',
      };
    }
  }
}

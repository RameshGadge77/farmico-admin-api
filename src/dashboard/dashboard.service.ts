import { Injectable } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import { ProductsService } from '../products/products.service';
import { ProductListingsService } from '../products/product-listings.service';
import { CommodityService } from '../products/commodity.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly usersService: UsersService,
    private readonly productsService: ProductsService,
    private readonly listingsService: ProductListingsService,
    private readonly commodityService: CommodityService,
  ) {}

  async getSummary() {
    try {
      const [
        userCounts,
        productCounts,
        commodityCounts,
        listingCounts,
        recentUsers,
        recentProducts,
        recentListings,
      ] = await Promise.all([
        this.usersService.getCounts(),
        this.productsService.getCounts(),
        this.commodityService.getCounts(),
        this.listingsService.getCounts(),
        this.usersService.getRecentUsers(5),
        this.productsService.getRecentProducts(5),
        this.listingsService.getRecentListings(5),
      ]);

      return {
        totalUsers: userCounts.total,
        users: userCounts.total,
        activeUsers: userCounts.active,
        pendingUsers: userCounts.pending,
        inactiveUsers: userCounts.inactive,
        totalProducts: productCounts.total,
        activeProducts: productCounts.active,
        inactiveProducts: productCounts.inactive,
        products: productCounts.active,
        totalCommodities: commodityCounts.total,
        activeCommodities: commodityCounts.active,
        inactiveCommodities: commodityCounts.inactive,
        commodities: commodityCounts.active,
        totalListings: listingCounts.total,
        activeListings: listingCounts.active,
        pendingListings: listingCounts.pending,
        inStockListings: listingCounts.inStock,
        lowStockListings: listingCounts.lowStock,
        pendingApprovals: userCounts.pending + listingCounts.pending,
        recentUsers,
        recentProducts,
        recentListings,
      };
    } catch (error) {
      console.error('Error in dashboard summary:', error);
      return {
        totalUsers: 0,
        users: 0,
        activeUsers: 0,
        pendingUsers: 0,
        inactiveUsers: 0,
        totalProducts: 0,
        activeProducts: 0,
        inactiveProducts: 0,
        products: 0,
        totalCommodities: 0,
        activeCommodities: 0,
        inactiveCommodities: 0,
        commodities: 0,
        totalListings: 0,
        activeListings: 0,
        pendingListings: 0,
        inStockListings: 0,
        lowStockListings: 0,
        pendingApprovals: 0,
        recentUsers: [],
        recentProducts: [],
        recentListings: [],
        error: 'Failed to fetch dashboard summary',
      };
    }
  }
}

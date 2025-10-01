import { Injectable, Inject, forwardRef } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { SellerInventory } from './schemas/seller-inventory.schema';
import { ProductListingsService } from './product-listings.service';

// Interface for storage allocation breakdown
export interface StorageAllocation {
  storageUnitId: string;
  listingId: string;
  quantity: number;
  storageInfo?: any; // Storage unit details
}

@Injectable()
export class SellerInventoryService {
  constructor(
    @InjectModel(SellerInventory.name)
    private sellerInventoryModel: Model<SellerInventory>,
    @Inject(forwardRef(() => ProductListingsService))
    private productListingsService: ProductListingsService,
  ) {}

  /**
   * Get or create seller inventory record for a product
   */
  async getOrCreateInventory(
    sellerId: string,
    productId: string,
  ): Promise<SellerInventory> {
    const sellerObjectId = new Types.ObjectId(sellerId);
    const productObjectId = new Types.ObjectId(productId);

    let inventory = await this.sellerInventoryModel.findOne({
      sellerId: sellerObjectId,
      productId: productObjectId,
    });

    if (!inventory) {
      inventory = await this.sellerInventoryModel.create({
        sellerId: sellerObjectId,
        productId: productObjectId,
        availableQuantity: 0,
        reservedQuantity: 0,
        totalQuantity: 0,
      });
    }

    return inventory;
  }

  /**
   * Add inventory when a new listing is created or units are added
   */
  async addInventory(
    sellerId: string,
    productId: string,
    quantity: number,
  ): Promise<void> {
    const sellerObjectId = new Types.ObjectId(sellerId);
    const productObjectId = new Types.ObjectId(productId);

    await this.sellerInventoryModel.updateOne(
      {
        sellerId: sellerObjectId,
        productId: productObjectId,
      },
      {
        $inc: {
          availableQuantity: quantity,
          totalQuantity: quantity,
        },
      },
      { upsert: true },
    );
  }

  /**
   * Reserve inventory when a sell order is placed
   */
  async reserveInventory(
    sellerId: string,
    productId: string,
    quantity: number,
  ): Promise<boolean> {
    const sellerObjectId = new Types.ObjectId(sellerId);
    const productObjectId = new Types.ObjectId(productId);

    const result = await this.sellerInventoryModel.updateOne(
      {
        sellerId: sellerObjectId,
        productId: productObjectId,
        availableQuantity: { $gte: quantity },
      },
      {
        $inc: {
          availableQuantity: -quantity,
          reservedQuantity: quantity,
        },
      },
    );

    return result.modifiedCount > 0;
  }

  /**
   * Release reserved inventory when a sell order is cancelled
   */
  async releaseInventory(
    sellerId: string,
    productId: string,
    quantity: number,
  ): Promise<void> {
    const sellerObjectId = new Types.ObjectId(sellerId);
    const productObjectId = new Types.ObjectId(productId);

    await this.sellerInventoryModel.updateOne(
      {
        sellerId: sellerObjectId,
        productId: productObjectId,
      },
      {
        $inc: {
          availableQuantity: quantity,
          reservedQuantity: -quantity,
        },
      },
    );
  }

  /**
   * Confirm sale - remove from reserved (already deducted from available)
   * Returns storage unit allocation breakdown
   */
  async confirmSale(
    sellerId: string,
    productId: string,
    quantity: number,
  ): Promise<StorageAllocation[]> {
    console.log(
      `🔍 CONFIRM SALE DEBUG: seller=${sellerId}, product=${productId}, quantity=${quantity}`,
    );
    
    const sellerObjectId = new Types.ObjectId(sellerId);
    const productObjectId = new Types.ObjectId(productId);

    // Get all product listings for this seller and product to determine storage allocation
    const listings =
      await this.productListingsService.getSellerListingsForProduct(
        sellerId,
        productId,
      );

    console.log(
      `🏢 Found ${listings.length} product listings for seller/product`,
    );
    listings.forEach((listing, i) => {
      console.log(
        `  Listing ${i + 1}: storage=${listing.storageUnit}, available=${listing.availableUnits}, status=${listing.status}`,
      );
    });

    const allocations: StorageAllocation[] = [];
    let remainingQuantity = quantity;

    // Allocate from available listings (LIFO - Last In, First Out)
    // Reverse the listings array to implement LIFO
    const lifoListings = [...listings].reverse();
    for (const listing of lifoListings) {
      if (remainingQuantity <= 0) break;
      
      const allocatedQuantity = Math.min(
        remainingQuantity,
        listing.availableUnits,
      );
      if (allocatedQuantity > 0) {
        // Deduct from this specific listing
        await this.productListingsService.updateAvailableUnits(
          listing._id.toString(),
          listing.availableUnits - allocatedQuantity,
        );

        // Add to allocation breakdown
        allocations.push({
          storageUnitId: listing.storageUnit.toString(),
          listingId: listing._id.toString(),
          quantity: allocatedQuantity,
          storageInfo: listing.storageUnit, // Will be populated if needed
        });

        console.log(
          `✅ Allocated ${allocatedQuantity} units from storage ${listing.storageUnit}`,
        );

        remainingQuantity -= allocatedQuantity;
      }
    }

    // Update overall seller inventory
    await this.sellerInventoryModel.updateOne(
      {
        sellerId: sellerObjectId,
        productId: productObjectId,
      },
      {
        $inc: {
          reservedQuantity: -quantity,
          totalQuantity: -quantity,
        },
      },
    );

    console.log(
      `📊 CONFIRM SALE RESULT: ${allocations.length} storage allocations created`,
    );
    allocations.forEach((allocation, i) => {
      console.log(
        `  Allocation ${i + 1}: ${allocation.quantity} units from storage ${allocation.storageUnitId}`,
      );
    });

    return allocations;
  }

  /**
   * Remove inventory when listing units are reduced or removed
   */
  async removeInventory(
    sellerId: string,
    productId: string,
    quantity: number,
  ): Promise<void> {
    const sellerObjectId = new Types.ObjectId(sellerId);
    const productObjectId = new Types.ObjectId(productId);

    await this.sellerInventoryModel.updateOne(
      {
        sellerId: sellerObjectId,
        productId: productObjectId,
      },
      {
        $inc: {
          availableQuantity: -quantity,
          totalQuantity: -quantity,
        },
      },
    );
  }

  /**
   * Get seller's available quantity for a specific product
   */
  async getAvailableQuantity(
    sellerId: string,
    productId: string,
  ): Promise<number> {
    const sellerObjectId = new Types.ObjectId(sellerId);
    const productObjectId = new Types.ObjectId(productId);

    const inventory = await this.sellerInventoryModel.findOne({
      sellerId: sellerObjectId,
      productId: productObjectId,
    });

    return inventory?.availableQuantity || 0;
  }

  /**
   * Get all inventory for a seller
   */
  async getSellerInventory(sellerId: string): Promise<SellerInventory[]> {
    const sellerObjectId = new Types.ObjectId(sellerId);

    return this.sellerInventoryModel
      .find({ sellerId: sellerObjectId })
      .populate('productId')
      .exec();
  }

  /**
   * Get total available units across all products for a seller
   */
  async getSellerTotalAvailableUnits(sellerId: string): Promise<number> {
    const sellerObjectId = new Types.ObjectId(sellerId);

    const result = await this.sellerInventoryModel.aggregate([
      {
        $match: {
          sellerId: sellerObjectId,
          availableQuantity: { $gt: 0 },
        },
      },
      {
        $group: {
          _id: null,
          totalAvailable: { $sum: '$availableQuantity' },
        },
      },
    ]);

    return result.length > 0 ? result[0].totalAvailable : 0;
  }

  /**
   * Rebuild inventory from existing product listings (for migration/sync)
   */
  async rebuildInventoryForSeller(sellerId: string): Promise<void> {
    // This method would be used to rebuild the inventory table from existing listings
    // Implementation would depend on your migration strategy
  }
}

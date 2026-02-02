import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product } from '../products/schemas/product.schema';
import { ProductListing } from '../products/schemas/product-listing.schema';
import { ProductAttribute } from '../product-attributes/schemas/attribute.schema';
import { SellerInventoryService } from '../products/seller-inventory.service';

@Injectable()
export class ProductMarketService {
  constructor(
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(ProductListing.name)
    private listingModel: Model<ProductListing>,
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
    private sellerInventoryService: SellerInventoryService,
  ) {}

  /**
   * Get all products that can be traded (have active listings)
   */
  async getAllTradableProducts() {
    // Get products that have at least one active, stock-approved listing
    const products = await this.productModel.aggregate([
      {
        $lookup: {
          from: 'productlistings',
          localField: '_id',
          foreignField: 'productId',
          as: 'listings',
        },
      },
      {
        $match: {
          'listings.status': 'active',
          'listings.stockApproved': true,
          'listings.availableUnits': { $gt: 0 },
        },
      },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'packagingUnit',
          foreignField: '_id',
          as: 'packagingUnitDetails',
        },
      },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'category',
          foreignField: '_id',
          as: 'categoryDetails',
        },
      },
      {
        $lookup: {
          from: 'productattributes',
          localField: 'qualityType',
          foreignField: '_id',
          as: 'qualityTypeDetails',
        },
      },
      {
        $addFields: {
          symbol: '$sku', // Use SKU as the trading symbol
          totalAvailableUnits: {
            $sum: {
              $map: {
                input: {
                  $filter: {
                    input: '$listings',
                    cond: {
                      $and: [
                        { $eq: ['$$this.status', 'active'] },
                        { $eq: ['$$this.stockApproved', true] },
                        { $gt: ['$$this.availableUnits', 0] },
                      ],
                    },
                  },
                },
                as: 'listing',
                in: '$$listing.availableUnits',
              },
            },
          },
        },
      },
      {
        $project: {
          _id: 1,
          name: 1,
          sku: 1,
          lowestTradeableUnit: 1,
          symbol: 1,
          totalAvailableUnits: 1,
          packagingUnit: { $arrayElemAt: ['$packagingUnitDetails.value', 0] },
          category: { $arrayElemAt: ['$categoryDetails.value', 0] },
          qualityType: { $arrayElemAt: ['$qualityTypeDetails.value', 0] },
        },
      },
    ]);

    return products;
  }

  /**
   * Generate trading symbol for a listing (uses listing skuId as symbol)
   */
  async generateProductSymbol(listingId: string): Promise<string> {
    console.log(`🔍 GENERATE SYMBOL DEBUG: listingId=${listingId}`);
    const listing = await this.listingModel.findById(listingId).exec();
    console.log(`🔍 GENERATE SYMBOL DEBUG: listing=${JSON.stringify(listing)}`);
    if (!listing) {
      throw new Error('Listing not found');
    }

    // Use listing skuId as the trading symbol
    return listing.skuId;
  }

  /**
   * Get listing by symbol (skuId)
   */
  async getProductBySymbol(symbol: string) {
    // Symbol is now the skuId from listing, so find listing by skuId
    const listing = await this.listingModel
      .findOne({ skuId: symbol })
      .populate('productId')
      .populate('receiptId')
      .populate('storageUnit')
      .exec();

    // Return the product data from the listing
    if (listing && listing.productId) {
      const product = await this.productModel
        .findById(listing.productId)
        .populate('packagingUnit')
        .populate('category')
        .populate('qualityType')
        .exec();

      return product;
    }

    return null;
  }

  /**
   * Get available listings for a product that can be sold
   */
  async getAvailableListingsForProduct(productId: string) {
    return this.listingModel
      .find({
        productId: new Types.ObjectId(productId),
        status: 'active',
        stockApproved: true,
        availableUnits: { $gt: 0 },
      })
      .populate('seller', 'name email')
      .exec();
  }

  /**
   * Validate that a sell order can be placed against a specific listing
   */
  async validateSellOrder(
    productListingId: string,
    quantity: number,
  ): Promise<boolean> {
    console.log(
      `🔍 VALIDATE SELL ORDER DEBUG: listingId=${productListingId}, quantity=${quantity}`,
    );
    const listing = await this.listingModel.findById(productListingId);

    console.log(
      `🔍 VALIDATE SELL ORDER DEBUG: listing=${JSON.stringify(listing)}`,
    );
    if (!listing) {
      throw new Error('Product listing not found');
    }

    if (listing.status !== 'active') {
      throw new Error('Product listing is not active');
    }

    if (listing.approvalStatus !== 'approved') {
      throw new Error('Product listing stock is not approved');
    }

    // Check available inventory in seller inventory table
    const availableQuantity =
      await this.sellerInventoryService.getAvailableQuantity(
        listing.seller.toString(),
        listing.productId.toString(),
      );

    if (availableQuantity < quantity) {
      throw new Error('Insufficient available units in seller inventory');
    }

    return true;
  }

  /**
   * Validate seller's inventory for a product (when no specific listing is provided)
   */
  async validateSellerInventory(
    sellerId: string,
    productId: string,
    quantity: number,
  ): Promise<boolean> {
    // Check if seller has any active, approved listings for this product
    const hasListings = await this.listingModel.findOne({
      seller: new Types.ObjectId(sellerId),
      productId: new Types.ObjectId(productId),
      status: 'active',
      stockApproved: true,
    });

    if (!hasListings) {
      throw new Error('No approved listings found for this product');
    }

    // Check available inventory in seller inventory table
    const availableQuantity =
      await this.sellerInventoryService.getAvailableQuantity(
        sellerId,
        productId,
      );

    if (availableQuantity < quantity) {
      throw new Error('Insufficient available units in seller inventory');
    }

    return true;
  }

  /**
   * Reserve inventory when a sell order is placed
   */
  async reserveInventory(productListingId: string, quantity: number) {
    const listing = await this.listingModel.findById(productListingId);

    if (!listing) {
      throw new Error('Product listing not found');
    }

    // Use SellerInventoryService to reserve inventory
    const success = await this.sellerInventoryService.reserveInventory(
      listing.seller.toString(),
      listing.productId.toString(),
      quantity,
    );

    if (!success) {
      throw new Error('Cannot reserve inventory: insufficient units');
    }
  }

  /**
   * Reserve inventory directly from seller's inventory (when no specific listing is provided)
   */
  async reserveSellerInventory(
    sellerId: string,
    productId: string,
    quantity: number,
  ): Promise<void> {
    // Use SellerInventoryService to reserve inventory directly
    const success = await this.sellerInventoryService.reserveInventory(
      sellerId,
      productId,
      quantity,
    );

    if (!success) {
      throw new Error('Cannot reserve inventory: insufficient units');
    }
  }

  /**
   * Release reserved inventory when a sell order is cancelled
   */
  async releaseInventory(productListingId: string, quantity: number) {
    const listing = await this.listingModel.findById(productListingId);

    if (!listing) {
      throw new Error('Product listing not found');
    }

    // Use SellerInventoryService to release inventory
    await this.sellerInventoryService.releaseInventory(
      listing.seller.toString(),
      listing.productId.toString(),
      quantity,
    );
  }
}

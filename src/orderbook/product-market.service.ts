import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Product } from '../products/schemas/product.schema';
import { ProductListing } from '../products/schemas/product-listing.schema';
import { ProductAttribute } from '../product-attributes/schemas/attribute.schema';

@Injectable()
export class ProductMarketService {
  constructor(
    @InjectModel(Product.name) private productModel: Model<Product>,
    @InjectModel(ProductListing.name)
    private listingModel: Model<ProductListing>,
    @InjectModel(ProductAttribute.name)
    private attributeModel: Model<ProductAttribute>,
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
   * Generate symbol from productId (e.g. for buy orders) - uses first active listing's skuId
   */
  async generateProductSymbolFromProductId(productId: string): Promise<string> {
    const listing = await this.listingModel
      .findOne({
        productId: new Types.ObjectId(productId),
        status: 'active',
        stockApproved: true,
        availableUnits: { $gt: 0 },
      })
      .select('skuId')
      .exec();
    if (!listing) {
      throw new Error('No active listing found for product');
    }
    return listing.skuId;
  }

  /**
   * Validate seller's overall inventory for a product (when no specific listing)
   */
  async validateSellerInventory(
    userId: string,
    productId: string,
    quantity: number,
  ): Promise<boolean> {
    const total = await this.listingModel
      .aggregate([
        {
          $match: {
            seller: new Types.ObjectId(userId),
            productId: new Types.ObjectId(productId),
            status: 'active',
            stockApproved: true,
          },
        },
        { $group: { _id: null, total: { $sum: '$availableUnits' } } },
      ])
      .then((r) => (r[0]?.total ?? 0));
    if (total < quantity) {
      throw new Error(
        `Insufficient seller inventory. Required: ${quantity}, Available: ${total}`,
      );
    }
    return true;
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

    if (!listing) {
      throw new Error('Product listing not found');
    }

    if (listing.status !== 'active') {
      throw new Error('Product listing is not active');
    }

    if (listing.approvalStage !== 'approved_stage2') {
      throw new Error('Product listing stock is not approved');
    }
    console.log(
      `🔍 VALIDATE SELL ORDER DEBUG: availableUnits=${listing.availableUnits}`,
    );
    if (listing.availableUnits < quantity) {
      throw new Error('Insufficient available units in product listing');
    }
    return true;
  }

}
